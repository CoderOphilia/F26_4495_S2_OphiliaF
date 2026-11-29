// Exercise history rendering and request cancellation through the app script.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadApp(fetch, protocol = "http:") {
    const elements = new Map();
    const timers = new Map();
    const downloads = [];
    const blobs = new Map();
    let nextTimer = 0;
    const drawing = new Proxy({}, {
        get: (target, key) => target[key] || (() => {}),
        set: (target, key, value) => { target[key] = value; return true; }
    });

    function createElement() {
        return {
            value: "0", checked: false, textContent: "", open: false,
            hidden: true, disabled: false, children: [], handlers: {},
            classList: { toggle() {} },
            addEventListener(name, handler) { this.handlers[name] = handler; },
            replaceChildren(...children) { this.children = children; },
            appendChild(child) { this.children.push(child); },
            click() { downloads.push({ filename: this.download, blob: blobs.get(this.href) }); },
            remove() {},
            setAttribute() {}, focus() {},
            getContext() { return drawing; },
            getBoundingClientRect() { return { width: 800, height: 365 }; },
            showModal() { this.open = true; },
            close() { this.open = false; this.handlers.close(); }
        };
    }

    function element(id) {
        if (!elements.has(id)) elements.set(id, createElement());
        return elements.get(id);
    }

    const context = vm.createContext({
        document: { getElementById: element, createElement, body: createElement(), addEventListener() {} },
        window: { devicePixelRatio: 1, location: { protocol } },
        ResizeObserver: class { observe() {} },
        getComputedStyle: () => ({ getPropertyValue: () => "#111111" }),
        AbortController, fetch,
        Blob,
        URL: {
            createObjectURL(blob) {
                const url = `blob:test-${blobs.size}`;
                blobs.set(url, blob);
                return url;
            },
            revokeObjectURL(url) { blobs.delete(url); }
        },
        setTimeout(callback) { timers.set(++nextTimer, callback); return nextTimer; },
        clearTimeout(id) { timers.delete(id); }
    });
    const source = fs.readFileSync(path.join(__dirname, "..", "script.js"), "utf8");
    vm.runInContext(source, context);
    return { context, element, timers, downloads, blobs };
}

function response(history, pagination = {}) {
    return { ok: true, json: async () => ({ history, has_more: false, next_before_id: null, ...pagination }) };
}

test("malformed saved records cannot be shown or exported and refresh permits recovery", async () => {
    let records;
    const app = loadApp(async () => response(records));
    for (const invalid of [
        null, record({id:0}), record({id:1.5}), record({id:Number.MAX_SAFE_INTEGER + 1}),
        record({analyzed_at_utc:"invalid"}), record({model:"unknown"}),
        record({prediction:"unknown"}), record({added_noise_snr_db:"40"}),
        record({added_noise_snr_db:10}), record({analysis_time_ms:-1}),
        record({analysis_time_ms:null}), record({analysis_time_ms:NaN}),
        record({analysis_time_ms:Infinity})
    ]) {
        records = [record(), invalid];
        await app.context.loadHistory();
        assert.equal(app.element("historyRows").children.length, 0);
        assert.equal(app.element("historyTableContainer").hidden, true);
        assert.equal(app.element("historyDownload").disabled, true);
        assert.equal(app.element("historyOlder").disabled, true);
        assert.equal(app.element("historyRefresh").disabled, false);
        assert.match(app.element("historyStatus").textContent, /Could not load history/);
        app.element("historyDownload").handlers.click();
        assert.equal(app.downloads.length, 0);
    }
    records = [record()];
    await app.element("historyRefresh").handlers.click();
    assert.equal(app.element("historyRows").children.length, 1);
    assert.equal(app.element("historyDownload").disabled, false);
});

test("inconsistent paging replies cannot enable the older-page control", async () => {
    let result;
    const app = loadApp(async () => ({ok:true,json:async () => result}));
    for (const invalid of [
        null, [], {history:[record()]},
        {history:[],has_more:true,next_before_id:null},
        {history:[record()],has_more:true,next_before_id:1},
        {history:[record()],has_more:true,next_before_id:"2"},
        {history:[record()],has_more:false,next_before_id:"1"},
        {history:Array.from({length:21}, () => record()),has_more:false,next_before_id:null}
    ]) {
        result = invalid;
        await app.context.loadHistory();
        assert.equal(app.element("historyRows").children.length, 0);
        assert.equal(app.element("historyOlder").disabled, true);
        assert.equal(app.element("historyDownload").disabled, true);
        assert.equal(app.element("historyRefresh").disabled, false);
    }
});

test("older pages use the server cursor and refresh returns to the newest results", async () => {
    const requests = [];
    const app = loadApp(async url => {
        requests.push(url);
        if (url.includes("before_id=21")) return response([record({id:20})], {has_more:false,next_before_id:null});
        return response([record({id:21})], {has_more:true,next_before_id:"21"});
    });
    await app.context.loadHistory();
    assert.equal(app.element("historyOlder").disabled, false);
    await app.element("historyOlder").handlers.click();
    assert.equal(requests[1], "/api/history?limit=20&before_id=21");
    assert.equal(app.element("historyOlder").disabled, true);
    assert.match(app.element("historyStatus").textContent, /older saved/);
    app.element("historyDownload").handlers.click();
    assert.match(await app.downloads[0].blob.text(), /\r\n"20",/);
    await app.element("historyRefresh").handlers.click({type:"click"});
    assert.equal(requests[2], "/api/history?limit=20");
    assert.equal(app.element("historyOlder").disabled, false);
    app.element("historyDialog").handlers.close();
    assert.equal(app.element("historyOlder").disabled, true);
});

function record(overrides = {}) {
    return {
        id: 1, analyzed_at_utc: "2026-11-11T18:00:00+00:00", prediction: "sag",
        model: "random_forest", added_noise_snr_db: null, analysis_time_ms: 1.25,
        ...overrides
    };
}

test("renders empty history, then displays saved summaries after refresh", async () => {
    let history = [];
    const app = loadApp(async (url, options) => {
        assert.equal(url, "/api/history?limit=20");
        assert.equal(options.cache, "no-store");
        return response(history);
    });
    await app.context.loadHistory();
    assert.match(app.element("historyStatus").textContent, /No saved analyses/);
    assert.equal(app.element("historyTableContainer").hidden, true);
    assert.equal(app.element("historyDownload").disabled, true);
    history = [record(), record({ prediction: "normal", model: "svm", added_noise_snr_db: 20 })];
    await app.element("historyRefresh").handlers.click();
    const rows = app.element("historyRows").children;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].children[1].textContent, "Problem detected: Voltage sag");
    assert.equal(rows[0].children[2].textContent, "Random Forest");
    assert.equal(rows[0].children[3].textContent, "Off");
    assert.equal(rows[0].children[4].textContent, "1.3 ms");
    assert.equal(rows[1].children[1].textContent, "Normal signal");
    assert.equal(rows[1].children[2].textContent, "SVM");
    assert.equal(rows[1].children[3].textContent, "20 dB");
    assert.equal(app.element("historyTableContainer").hidden, false);
    assert.equal(app.element("historyDownload").disabled, false);
    assert.equal(app.timers.size, 0);
});

test("a service failure clears stale rows and permits retry", async () => {
    let failing = false;
    const app = loadApp(async () => {
        if (failing) throw new Error("offline");
        return response([record()]);
    });
    await app.context.loadHistory();
    failing = true;
    await app.context.loadHistory();
    assert.equal(app.element("historyRows").children.length, 0);
    assert.equal(app.element("historyTableContainer").hidden, true);
    assert.match(app.element("historyStatus").textContent, /Could not load history/);
    assert.equal(app.element("historyRefresh").disabled, false);
    assert.equal(app.element("historyDownload").disabled, true);
    failing = false;
    await app.context.loadHistory();
    assert.equal(app.element("historyRows").children.length, 1);
});

test("closing and reopening prevents the previous request replacing fresh rows", async () => {
    let resolvePrevious;
    let calls = 0;
    const app = loadApp(async () => {
        calls++;
        if (calls === 1) return new Promise(resolve => { resolvePrevious = resolve; });
        return response([record({ prediction: "swell" })]);
    });
    const pending = app.context.loadHistory();
    app.element("historyDialog").handlers.close();
    await app.context.loadHistory();
    resolvePrevious(response([record({ prediction: "interruption" })]));
    await pending;
    assert.equal(app.element("historyRows").children[0].children[1].textContent, "Problem detected: Voltage swell");
    assert.equal(app.element("historyRefresh").disabled, false);
});

test("a timed out request offers retry and restores the refresh control", async () => {
    const app = loadApp((url, options) => new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () => reject({ name: "AbortError" }));
    }));
    const pending = app.context.loadHistory();
    const timeout = [...app.timers.values()][0];
    timeout();
    await pending;
    assert.match(app.element("historyStatus").textContent, /timed out/);
    assert.equal(app.element("historyRefresh").disabled, false);
});

test("a direct HTML preview explains how to reach saved history", async () => {
    const app = loadApp(() => { throw new Error("Unexpected network call"); }, "file:");
    await app.context.loadHistory();
    assert.match(app.element("historyStatus").textContent, /local server/);
    assert.equal(app.element("historyTableContainer").hidden, true);
});

test("exports exactly the shown records with UTC dates and unrounded durations", async () => {
    const app = loadApp(async () => response([
        record({ id: 9, analysis_time_ms: 1.23456 }),
        record({ id: 8, model: "svm", added_noise_snr_db: 30 })
    ]));
    await app.context.loadHistory();
    app.element("historyDownload").handlers.click();
    assert.equal(app.downloads.length, 1);
    const download = app.downloads[0];
    assert.equal(download.filename, "analysis_history.csv");
    assert.equal(download.blob.type, "text/csv;charset=utf-8");
    const lines = (await download.blob.text()).split("\r\n");
    assert.equal(lines.length, 3);
    assert.equal(lines[0], "id,analyzed_at_utc,prediction,model,added_noise_snr_db,analysis_time_ms");
    assert.equal(lines[1], '"9","2026-11-11T18:00:00+00:00","sag","random_forest","","1.23456"');
    assert.equal(lines[2], '"8","2026-11-11T18:00:00+00:00","sag","svm","30","1.25"');
    for (const callback of [...app.timers.values()]) callback();
    assert.equal(app.blobs.size, 0);
    app.element("historyDialog").handlers.close();
    assert.equal(app.element("historyDownload").disabled, true);
    app.element("historyDownload").handlers.click();
    assert.equal(app.downloads.length, 1);
});

test("refresh clears the previous export snapshot while a newer request is pending", async () => {
    let complete;
    let calls = 0;
    const app = loadApp(async () => {
        if (++calls === 1) return response([record()]);
        return new Promise(resolve => { complete = resolve; });
    });
    await app.context.loadHistory();
    const pending = app.context.loadHistory();
    assert.equal(app.element("historyDownload").disabled, true);
    app.element("historyDownload").handlers.click();
    assert.equal(app.downloads.length, 0);
    complete(response([]));
    await pending;
    assert.equal(app.element("historyDownload").disabled, true);
});

test("the shared download helper preserves the waveform CSV format and filename", async () => {
    const app = loadApp(async () => response([]));
    vm.runInContext("times = [0, 0.01]; previewSignal = [0, -0.5]; uploadedFileName = 'sample.csv';", app.context);
    app.element("downloadButton").handlers.click();
    assert.equal(app.downloads[0].filename, "sample_preview.csv");
    assert.equal(await app.downloads[0].blob.text(), "time_seconds,voltage_relative\n0,0\n0.01,-0.5");
});

function recordingCSV(count, rate, jitter = 0) {
    const rows = ["time_seconds,voltage_relative"];
    for (let index = 0; index < count; index++) {
        const time = index / rate + (index % 2) * jitter / rate;
        rows.push(`${time},${Math.sin(2 * Math.PI * 60 * time)}`);
    }
    return rows.join("\n");
}

async function uploadRecording(app, csv) {
    app.element("cleanedData").checked = true;
    app.element("cleanedData").handlers.change();
    app.element("csvFile").files = [{
        name: "recording.csv", size: Buffer.byteLength(csv), text: async () => csv
    }];
    await app.element("csvFile").handlers.change();
}

test("an unsupported sample count remains available for preview and download", async () => {
    let requests = 0;
    const app = loadApp(async () => { requests++; });
    await uploadRecording(app, recordingCSV(600, 6000));
    assert.equal(app.element("sampleCount").textContent, "600");
    assert.equal(app.element("chartEmpty").hidden, true);
    assert.equal(app.element("downloadButton").disabled, false);
    assert.equal(app.element("analyzeButton").disabled, true);
    assert.match(app.element("resultMessage").textContent, /exactly 1,200/);
    app.element("noiseSlider").value = "1";
    app.element("noiseSlider").handlers.input();
    app.element("modelSelect").handlers.change();
    assert.match(app.element("status").textContent, /exactly 1,200/);
    await app.element("analyzeButton").handlers.click();
    assert.equal(requests, 0);
    app.element("downloadButton").handlers.click();
    assert.equal((await app.downloads[0].blob.text()).split("\n").length, 601);
});

test("unsupported sampling rates and intervals are caught before classification", async () => {
    const app = loadApp(() => { throw new Error("Unexpected classification request"); });
    for (const csv of [recordingCSV(1200, 5000), recordingCSV(1200, 6004, 0.0008)]) {
        await uploadRecording(app, csv);
        assert.equal(app.element("sampleCount").textContent, "1,200");
        assert.equal(app.element("analyzeButton").disabled, true);
        assert.equal(app.element("downloadButton").disabled, false);
        assert.match(app.element("resultMessage").textContent, /6,000 Hz/);
        await app.element("analyzeButton").handlers.click();
    }
});

test("uploading a supported recording restores analysis and submits the waveform", async () => {
    const requests = [];
    const app = loadApp(async (url, options) => {
        requests.push({ url, payload: JSON.parse(options.body) });
        return { ok: true, json: async () => ({ prediction: "normal" }) };
    });
    await uploadRecording(app, recordingCSV(600, 6000));
    assert.equal(app.element("analyzeButton").disabled, true);
    const csv = fs.readFileSync(path.join(__dirname, "..", "..", "normal_signal.csv"), "utf8");
    await uploadRecording(app, csv);
    assert.equal(app.element("analyzeButton").disabled, false);
    assert.match(app.element("resultMessage").textContent, /Select Analyze Signal/);
    await app.element("analyzeButton").handlers.click();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "/api/classify");
    assert.equal(requests[0].payload.time_seconds.length, 1200);
    assert.equal(requests[0].payload.voltage_relative.length, 1200);
    assert.equal(app.element("prediction").textContent, "Normal signal");
    assert.equal(app.element("analyzeButton").disabled, false);
});

test("flat and out-of-range voltage stays previewable without sending analysis requests", async () => {
    let requests = 0;
    const app = loadApp(async () => { requests++; });
    for (const value of [0, 1, 6, -6]) {
        const csv = recordingCSV(1200, 6000).trim().split("\n").map((line, index) => {
            return index === 0 ? line : `${line.split(",")[0]},${value}`;
        }).join("\n");
        await uploadRecording(app, csv);
        assert.equal(app.element("analyzeButton").disabled, true);
        assert.equal(app.element("downloadButton").disabled, false);
        assert.equal(app.element("chartEmpty").hidden, true);
        assert.match(app.element("resultMessage").textContent, Math.abs(value) > 5 ? /nominal peak 1.0/ : /flat recording/);
        await app.element("analyzeButton").handlers.click();
        app.element("downloadButton").handlers.click();
        assert.match(await app.downloads.at(-1).blob.text(), /time_seconds,voltage_relative/);
    }
    assert.equal(requests, 0);
    await uploadRecording(app, recordingCSV(1200, 6000));
    assert.equal(app.element("analyzeButton").disabled, false);
});

test("changing noise reevaluates the displayed voltage and restores analysis when switched off", async () => {
    const app = loadApp(() => { throw new Error("Unexpected classification request"); });
    await uploadRecording(app, recordingCSV(1200, 6000));
    vm.runInContext("randomGaussian = () => 100", app.context);
    app.element("noiseSlider").value = "3";
    app.element("noiseSlider").handlers.input();
    assert.equal(app.element("analyzeButton").disabled, true);
    assert.match(app.element("resultMessage").textContent, /nominal peak 1.0/);
    await app.element("analyzeButton").handlers.click();
    app.element("noiseSlider").value = "0";
    app.element("noiseSlider").handlers.input();
    assert.equal(app.element("analyzeButton").disabled, false);
    assert.match(app.element("resultMessage").textContent, /Select Analyze Signal/);
});

test("an HTML response explains how to start the API and allows retry", async () => {
    let failing = true;
    const app = loadApp(async () => {
        if (failing) return { ok: false, json: async () => { throw new SyntaxError("Unexpected token <"); } };
        return { ok: true, json: async () => ({ prediction: "normal" }) };
    });
    await uploadRecording(app, recordingCSV(1200, 6000));
    await app.element("analyzeButton").handlers.click();
    assert.equal(app.element("prediction").textContent, "Analysis unavailable");
    assert.match(app.element("resultMessage").textContent, /Start BackEnd\/app.py/);
    assert.equal(app.element("analyzeButton").disabled, false);
    assert.equal(app.timers.size, 0);
    failing = false;
    await app.element("analyzeButton").handlers.click();
    assert.equal(app.element("prediction").textContent, "Normal signal");
});

test("invalid responses and service errors show a useful message and restore controls", async () => {
    for (const result of [null, [], "text", { error: "The analysis could not be saved." }]) {
        const app = loadApp(async () => ({ ok: !result?.error, json: async () => result }));
        await uploadRecording(app, recordingCSV(1200, 6000));
        await app.element("analyzeButton").handlers.click();
        assert.equal(app.element("prediction").textContent, "Analysis unavailable");
        assert.match(app.element("resultMessage").textContent, result?.error ? /could not be saved/ : /valid analysis response/);
        assert.equal(app.element("analyzeButton").disabled, false);
        assert.equal(app.timers.size, 0);
    }
});

test("example loading requires confirmation and never fetches an arbitrary path", async () => {
    let requests = 0;
    const app = loadApp(async () => { requests++; throw new Error("Unexpected request"); });
    app.element("exampleSelect").value = "normal";
    assert.equal(app.element("loadExample").disabled, true);
    await app.element("loadExample").handlers.click();
    assert.equal(requests, 0);
    app.element("cleanedData").checked = true;
    app.element("cleanedData").handlers.change();
    app.element("exampleSelect").value = "../../private.csv";
    await app.element("loadExample").handlers.click();
    assert.equal(requests, 0);
    assert.match(app.element("status").textContent, /available example/);
});

test("a measured example shares CSV validation and clears provenance on a user upload", async () => {
    const requests = [];
    const app = loadApp(async (url, options) => {
        requests.push({ url, options });
        return { ok: true, text: async () => recordingCSV(1200, 6000) };
    });
    app.element("cleanedData").checked = true;
    app.element("cleanedData").handlers.change();
    app.element("exampleSelect").value = "measured_lamp";
    await app.element("loadExample").handlers.click();
    assert.equal(requests[0].url, "examples/plaid_1756_050ms.csv");
    assert.equal(app.element("sampleCount").textContent, "1,200");
    assert.equal(app.element("sampleRate").textContent, "6000.0 Hz");
    assert.equal(app.element("analyzeButton").disabled, false);
    assert.equal(app.element("recordingOrigin").hidden, false);
    assert.match(app.element("recordingOrigin").textContent, /not independently confirmed/);
    assert.equal(app.timers.size, 0);
    await uploadRecording(app, recordingCSV(1200, 6000));
    assert.equal(app.element("recordingOrigin").hidden, true);
    assert.equal(app.element("recordingOrigin").textContent, "");
});

test("failed or malformed example loading clears stale results and allows retry", async () => {
    let mode = "missing";
    const app = loadApp(async () => ({
        ok: mode !== "missing",
        text: async () => mode === "malformed" ? "<html>not a recording</html>" : recordingCSV(1200, 6000)
    }));
    await uploadRecording(app, recordingCSV(1200, 6000));
    app.element("exampleSelect").value = "normal";
    for (mode of ["missing", "malformed"]) {
        await app.element("loadExample").handlers.click();
        assert.equal(app.element("sampleCount").textContent, "No data");
        assert.equal(app.element("analyzeButton").disabled, true);
        assert.equal(app.element("loadExample").disabled, false);
        assert.equal(app.timers.size, 0);
    }
    mode = "valid";
    await app.element("loadExample").handlers.click();
    assert.equal(app.element("analyzeButton").disabled, false);
    assert.match(app.element("recordingOrigin").textContent, /training example/);
});

test("every packaged example has a valid checksum and the supported recording format", () => {
    const crypto = require("node:crypto");
    const examples = path.join(__dirname, "..", "examples");
    const provenance = JSON.parse(fs.readFileSync(path.join(examples, "provenance.json"), "utf8"));
    const app = loadApp(async () => { throw new Error("No request expected"); });
    assert.equal(provenance.records.length, 7);
    for (const record of provenance.records) {
        const bytes = fs.readFileSync(path.join(examples, record.file));
        assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"), record.sha256);
        const recording = app.context.parseCSV(bytes.toString("utf8"));
        assert.equal(recording.times.length, 1200);
        assert.ok(Math.abs(recording.sampleRate - 6000) < 1e-6);
        if (record.kind === "measured") assert.equal(record.label, null);
    }
});
