// ---------- FIND THE HTML ELEMENTS ----------

const fileInput = document.getElementById("csvFile");
const fileName = document.getElementById("fileName");
const exampleSelect = document.getElementById("exampleSelect");
const loadExample = document.getElementById("loadExample");
const recordingOrigin = document.getElementById("recordingOrigin");
const exampleGuide = document.getElementById("exampleGuide");

const noiseSlider = document.getElementById("noiseSlider");
const noiseLabel = document.getElementById("noiseLabel");
const modelSelect = document.getElementById("modelSelect");

const analyzeButton = document.getElementById("analyzeButton");
const downloadButton = document.getElementById("downloadButton");

const sampleCount = document.getElementById("sampleCount");
const sampleRate = document.getElementById("sampleRate");
const rmsValue = document.getElementById("rmsValue");

const prediction = document.getElementById("prediction");
const resultMessage = document.getElementById("resultMessage");
const cleanedData = document.getElementById("cleanedData");
const contactButton = document.getElementById("contactButton");
const contactPanel = document.getElementById("contactPanel");
const contactClose = document.getElementById("contactClose");
const historyButton = document.getElementById("historyButton");
const historyDialog = document.getElementById("historyDialog");
const historyClose = document.getElementById("historyClose");
const historyRefresh = document.getElementById("historyRefresh");
const historyOlder = document.getElementById("historyOlder");
const historyDownload = document.getElementById("historyDownload");
const historyStatus = document.getElementById("historyStatus");
const historyRows = document.getElementById("historyRows");
const historyTableContainer = document.getElementById("historyTableContainer");
const statusMessage = document.getElementById("status");

const canvas = document.getElementById("waveform");
const chartEmpty = document.getElementById("chartEmpty");
const context = canvas.getContext("2d");


// ---------- STORE THE CURRENT SIGNAL ----------

// Each position in these arrays describes one measurement.
let times = [];
let originalSignal = [];
let previewSignal = [];

let uploadedFileName = "";
let estimatedSampleRate = 0;
let busy = false;
let historyRequest = null;
let historyRecords = [];
let historyNextBeforeId = null;

// Slider positions: 0 = off, 1 = 40 dB, 2 = 30 dB, 3 = 20 dB.
const noiseConditions = [null, 40, 30, 20];

const exampleRecordings = {
    normal: { file: "synthetic_normal.csv", kind: "synthetic" },
    sag: { file: "synthetic_sag.csv", kind: "synthetic" },
    swell: { file: "synthetic_swell.csv", kind: "synthetic" },
    interruption: { file: "synthetic_interruption.csv", kind: "synthetic" },
    harmonic_distortion: { file: "synthetic_harmonic_distortion.csv", kind: "synthetic" },
    measured_lamp: { file: "plaid_1756_050ms.csv", kind: "measured" },
    measured_vacuum: { file: "plaid_1757_050ms.csv", kind: "measured" }
};


// ---------- GENERAL INTERFACE FUNCTIONS ----------

function setStatus(message, isError = false) {
    statusMessage.textContent = message;
    statusMessage.hidden = !message;
    statusMessage.classList.toggle("error", isError);
}

function resetResult() {
    prediction.textContent = "No result yet";

    resultMessage.textContent = !cleanedData.checked
        ? "Confirm your data is cleaned, then upload a CSV."
        : times.length > 0
            ? classificationIssue() || "Select Analyze Signal to check this recording."
            : "Upload a cleaned CSV recording to begin.";
}

function classificationIssue() {
    if (times.length !== 1200) {
        return "Classification needs exactly 1,200 measurements. Preview and CSV download are available.";
    }
    const expectedStep = 1 / 6000;
    const stepTolerance = expectedStep * 0.001 + 1e-10;
    const hasUnsupportedStep = times.slice(1).some((time, index) => {
        return Math.abs(time - times[index] - expectedStep) > stepTolerance;
    });
    if (Math.abs(estimatedSampleRate - 6000) > 6 + 1e-8 || hasUnsupportedStep) {
        return "Classification needs evenly spaced measurements at 6,000 Hz. Preview and CSV download are available.";
    }
    if (previewSignal.some(value => !Number.isFinite(value) || Math.abs(value) > 5)) {
        return "Classification needs relative voltage with nominal peak 1.0 and magnitudes no greater than 5. Preview and CSV download are available.";
    }
    if (previewSignal.every(value => value === previewSignal[0])) {
        return "A flat recording cannot be classified. Include the waveform before and after an interruption. Preview and CSV download are available.";
    }
    return "";
}

function updateControls() {
    const hasSignal = cleanedData.checked && times.length > 0;

    cleanedData.disabled = busy;
    fileInput.disabled = busy || !cleanedData.checked;
    modelSelect.disabled = busy || !cleanedData.checked;
    exampleSelect.disabled = busy || !cleanedData.checked;
    loadExample.disabled = busy || !cleanedData.checked;

    noiseSlider.disabled = busy || !hasSignal;
    analyzeButton.disabled = busy || !hasSignal || Boolean(classificationIssue());
    downloadButton.disabled = busy || !hasSignal;
}

function clearRecording() {
    times = [];
    originalSignal = [];
    previewSignal = [];

    uploadedFileName = "";
    estimatedSampleRate = 0;

    fileName.textContent = "No file selected.";
    recordingOrigin.textContent = "";
    recordingOrigin.hidden = true;
    sampleCount.textContent = "No data";
    sampleRate.textContent = "No data";
    rmsValue.textContent = "No data";

    noiseSlider.value = "0";
    noiseLabel.textContent = "Off";
    noiseSlider.setAttribute("aria-valuetext", noiseLabel.textContent);

    resetResult();
    updateControls();
    drawWaveform();
}


// ---------- READ AND CHECK THE CSV ----------

function parseCSV(text) {
    // Remove an optional byte-order mark and surrounding whitespace.
    const cleanedText = text.replace(/^\uFEFF/, "").trim();

    if (cleanedText === "") {
        throw new Error("The CSV file is empty.");
    }

    const lines = cleanedText
        .split(/\r?\n/)
        .filter(line => line.trim() !== "");

    const header = lines[0]
        .split(",")
        .map(value => value.trim());

    if (
        header.length !== 2 ||
        header[0] !== "time_seconds" ||
        header[1] !== "voltage_relative"
    ) {
        throw new Error(
            "The CSV header must be: time_seconds,voltage_relative"
        );
    }

    const rows = lines.slice(1);

    if (rows.length < 4 || rows.length > 50000) {
        throw new Error(
            "Please upload between 4 and 50,000 measurements."
        );
    }

    const loadedTimes = [];
    const loadedSignal = [];

    rows.forEach((line, index) => {
        const cells = line
            .split(",")
            .map(value => value.trim());

        if (
            cells.length !== 2 ||
            cells.some(value => value === "")
        ) {
            throw new Error(
                `Measurement ${index + 1} must contain two numbers.`
            );
        }

        const timeValue = Number(cells[0]);
        const voltageValue = Number(cells[1]);

        if (
            !Number.isFinite(timeValue) ||
            !Number.isFinite(voltageValue)
        ) {
            throw new Error(
                `Measurement ${index + 1} contains an invalid number.`
            );
        }

        if (
            index > 0 &&
            timeValue <= loadedTimes[index - 1]
        ) {
            throw new Error(
                "Timestamps must increase with every measurement."
            );
        }

        loadedTimes.push(timeValue);
        loadedSignal.push(voltageValue);
    });

    // Estimate the time between consecutive measurements.
    const averageStep =
        (loadedTimes[loadedTimes.length - 1] - loadedTimes[0]) /
        (loadedTimes.length - 1);

    if (
        !Number.isFinite(averageStep) ||
        averageStep <= 0 ||
        !Number.isFinite(1 / averageStep)
    ) {
        throw new Error("The recording has an invalid time interval.");
    }

    const tolerance = Math.max(averageStep * 0.001, 1e-10);

    for (let index = 1; index < loadedTimes.length; index++) {
        const currentStep =
            loadedTimes[index] - loadedTimes[index - 1];

        if (Math.abs(currentStep - averageStep) > tolerance) {
            throw new Error(
                "This prototype requires evenly spaced timestamps."
            );
        }
    }

    return {
        times: loadedTimes,
        signal: loadedSignal,
        sampleRate: 1 / averageStep
    };
}


// ---------- HANDLE A FILE SELECTION ----------

function loadRecordingText(text, name, origin = "") {
    const recording = parseCSV(text);
    times = recording.times;
    originalSignal = recording.signal;
    estimatedSampleRate = recording.sampleRate;
    uploadedFileName = name;
    fileName.textContent = uploadedFileName;
    recordingOrigin.textContent = origin;
    recordingOrigin.hidden = !origin;
    sampleCount.textContent = times.length.toLocaleString();
    sampleRate.textContent = estimatedSampleRate.toFixed(1) + " Hz";
    updatePreview();
    setStatus(`Loaded ${uploadedFileName}: ${times.length.toLocaleString()} measurements.`);
}

fileInput.addEventListener("change", async () => {
    if (!cleanedData.checked) {
        fileInput.value = "";
        setStatus("Confirm that your CSV contains cleaned data before uploading.", true);
        return;
    }
    const file = fileInput.files[0];

    if (!file) {
        return;
    }

    busy = true;
    clearRecording();

    setStatus("Reading your voltage recording...");

    try {
        if (file.size > 5 * 1024 * 1024) {
            throw new Error("Please upload a file smaller than 5 MB.");
        }

        const text = await file.text();
        loadRecordingText(text, file.name);
    } catch (error) {
        clearRecording();
        fileInput.value = "";

        setStatus(error.message, true);
    } finally {
        busy = false;
        updateControls();
    }
});

loadExample.addEventListener("click", async () => {
    if (!cleanedData.checked || busy) return;
    if (window.location.protocol === "file:") {
        setStatus("To load examples, start BackEnd/app.py and open http://127.0.0.1:5000.", true);
        return;
    }
    if (!Object.hasOwn(exampleRecordings, exampleSelect.value)) {
        setStatus("Choose one of the available example recordings.", true);
        return;
    }
    const example = exampleRecordings[exampleSelect.value];
    busy = true;
    clearRecording();
    fileInput.value = "";
    setStatus("Loading the example recording...");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await fetch(`examples/${example.file}`, { signal: controller.signal });
        if (!response.ok) throw new Error("The example could not be loaded. Please try again.");
        const text = await response.text();
        if (text.length > 5 * 1024 * 1024) throw new Error("The example file is too large.");
        const origin = example.kind === "measured"
            ? "Measured PLAID voltage, converted for this app. The power-quality label is not independently confirmed."
            : "Computer-generated training example with a known label. Use the separate test reports to assess accuracy.";
        loadRecordingText(text, example.file, origin);
        exampleGuide.open = false;
    } catch (error) {
        clearRecording();
        setStatus(error.name === "AbortError"
            ? "Loading the example timed out. Check the connection and try again."
            : error.message, true);
    } finally {
        clearTimeout(timeout);
        busy = false;
        updateControls();
        if (times.length > 0 && !analyzeButton.disabled) analyzeButton.focus();
    }
});


// ---------- CALCULATE RMS AMPLITUDE ----------

function calculateRMS(values) {
    // Scale first to avoid squaring very large values directly.
    let largestMagnitude = 0;

    for (const value of values) {
        largestMagnitude = Math.max(
            largestMagnitude,
            Math.abs(value)
        );
    }

    if (largestMagnitude === 0) {
        return 0;
    }

    let normalizedSquares = 0;

    for (const value of values) {
        normalizedSquares += (value / largestMagnitude) ** 2;
    }

    return largestMagnitude *
        Math.sqrt(normalizedSquares / values.length);
}


// ---------- GENERATE GAUSSIAN NOISE ----------

function randomGaussian() {
    // Box-Muller transform: two uniform random numbers
    // produce one normally distributed random value.
    const first = Math.max(Math.random(), Number.MIN_VALUE);
    const second = Math.random();

    return Math.sqrt(-2 * Math.log(first)) *
        Math.cos(2 * Math.PI * second);
}


// ---------- UPDATE THE SIGNAL PREVIEW ----------

function updatePreview() {
    const sliderPosition = Number(noiseSlider.value);
    const snr = noiseConditions[sliderPosition];

    noiseLabel.textContent =
        snr === null ? "Off" : `${snr} dB`;
    noiseSlider.setAttribute("aria-valuetext", noiseLabel.textContent);

    if (snr === null) {
        // Copy the uploaded values without adding noise.
        previewSignal = [...originalSignal];
    } else {
        const signalRMS = calculateRMS(originalSignal);

        // Equivalent to noise_power = signal_power / 10^(SNR / 10).
        const noiseStandardDeviation =
            signalRMS / Math.pow(10, snr / 20);

        previewSignal = originalSignal.map(value => {
            return value +
                noiseStandardDeviation * randomGaussian();
        });
    }

    rmsValue.textContent =
        calculateRMS(previewSignal).toFixed(4);

    resetResult();
    drawWaveform();
    updateControls();
}

noiseSlider.addEventListener("input", () => {
    if (times.length === 0) {
        return;
    }

    updatePreview();

    const noiseIsOff = Number(noiseSlider.value) === 0;

    setStatus(
        classificationIssue() || (noiseIsOff
            ? "Showing the uploaded recording without added noise."
            : "Preview updated with a new random noise sample. Analyze again.")
    );
});

modelSelect.addEventListener("change", () => {
    resetResult();

    if (times.length > 0) {
        setStatus(
            classificationIssue() || "Model selection changed. Analyze again to get a prediction."
        );
    }
});


// ---------- DRAW THE WAVEFORM ----------

function drawWaveform() {
    const bounds = canvas.getBoundingClientRect();
    const pixelRatio = window.devicePixelRatio || 1;

    // Higher-resolution canvas for high-density displays.
    canvas.width = Math.round(bounds.width * pixelRatio);
    canvas.height = Math.round(bounds.height * pixelRatio);

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    const width = bounds.width;
    const height = bounds.height;

    context.clearRect(0, 0, width, height);

    const hasSignal = times.length > 0;

    chartEmpty.hidden = hasSignal;

    if (!hasSignal) {
        canvas.setAttribute(
            "aria-label",
            "Voltage waveform. No recording loaded."
        );

        return;
    }

    canvas.setAttribute(
        "aria-label",
        `Voltage waveform with ${times.length} measurements. ` +
        `Added noise: ${noiseLabel.textContent}.`
    );

    const margin = {
        left: 55,
        right: 22,
        top: 20,
        bottom: 48
    };

    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;

    const startTime = times[0];
    const endTime = times[times.length - 1];

    // Keep a consistent minimum scale for the example signals.
    let amplitudeLimit = 1.7;

    for (let index = 0; index < times.length; index++) {
        amplitudeLimit = Math.max(
            amplitudeLimit,
            Math.abs(originalSignal[index]) * 1.1,
            Math.abs(previewSignal[index]) * 1.1
        );
    }

    function mapX(value) {
        return margin.left +
            ((value - startTime) / (endTime - startTime)) *
            plotWidth;
    }

    function mapY(value) {
        return margin.top +
            ((amplitudeLimit - value) / (2 * amplitudeLimit)) *
            plotHeight;
    }

    const chartStyle = getComputedStyle(canvas);
    const chartColor = name => chartStyle.getPropertyValue(name).trim();

    context.font = "11px Consolas, monospace";
    context.lineWidth = 1;

    // Horizontal grid lines and amplitude labels.
    context.textAlign = "right";

    for (let index = 0; index <= 4; index++) {
        const value =
            amplitudeLimit - (index / 4) * 2 * amplitudeLimit;

        const y = mapY(value);

        context.strokeStyle = chartColor("--chart-grid");
        context.beginPath();
        context.moveTo(margin.left, y);
        context.lineTo(width - margin.right, y);
        context.stroke();

        context.fillStyle = chartColor("--chart-label");
        context.fillText(
            value.toFixed(1),
            margin.left - 8,
            y + 4
        );
    }

    // Time labels along the horizontal axis.
    context.textAlign = "center";

    for (let index = 0; index <= 4; index++) {
        const value =
            startTime + (index / 4) * (endTime - startTime);

        context.fillText(
            value.toFixed(3),
            mapX(value),
            height - 29
        );
    }

    // Axis titles.
    context.fillText(
        "Time (seconds)",
        margin.left + plotWidth / 2,
        height - 8
    );

    context.save();
    context.translate(14, margin.top + plotHeight / 2);
    context.rotate(-Math.PI / 2);
    context.fillText("Relative amplitude", 0, 0);
    context.restore();

    function drawLine(values, color) {
        context.strokeStyle = color;
        context.lineWidth = 1.4;
        context.beginPath();

        for (let index = 0; index < values.length; index++) {
            const x = mapX(times[index]);
            const y = mapY(values[index]);

            if (index === 0) {
                context.moveTo(x, y);
            } else {
                context.lineTo(x, y);
            }
        }

        context.stroke();
    }

    drawLine(originalSignal, chartColor("--chart-original"));

    if (Number(noiseSlider.value) !== 0) {
        drawLine(previewSignal, chartColor("--chart-preview"));
    }
}

// Redraw when the chart changes size.
const chartObserver = new ResizeObserver(drawWaveform);
chartObserver.observe(canvas);


// ---------- DOWNLOAD THE CURRENT PREVIEW ----------

downloadButton.addEventListener("click", () => {
    if (times.length === 0) {
        return;
    }

    const rows = ["time_seconds,voltage_relative"];

    for (let index = 0; index < times.length; index++) {
        rows.push(`${times[index]},${previewSignal[index]}`);
    }

    const baseName = uploadedFileName.replace(/\.csv$/i, "");
    downloadCSV(rows.join("\n"), `${baseName}_preview.csv`);
    setStatus("The displayed signal was downloaded as a CSV.");
});

function downloadCSV(csvContent, filename) {
    const blob = new Blob(
        [csvContent],
        { type: "text/csv;charset=utf-8" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1000);
}


// ---------- REQUEST A PREDICTION FROM FLASK ----------

analyzeButton.addEventListener("click", async () => {
    if (!cleanedData.checked || times.length === 0 || busy) {
        return;
    }

    resetResult();
    const recordingIssue = classificationIssue();
    if (recordingIssue) {
        setStatus(recordingIssue, true);
        updateControls();
        return;
    }

    // Local HTML preview supports upload, plotting, noise, and download.
    // Classification requires the page to be served through Flask.
    if (window.location.protocol === "file:") {
        setStatus(
            "To run ML analysis, open this page through the Flask " +
            "application. CSV preview and noise controls work here.",
            true
        );

        return;
    }

    busy = true;
    updateControls();

    analyzeButton.textContent = "Analyzing...";
    setStatus("Sending the displayed signal for classification...");

    const controller = new AbortController();

    const timeout = setTimeout(() => {
        controller.abort();
    }, 30000);

    try {
        const response = await fetch("/api/classify", {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            signal: controller.signal,

            body: JSON.stringify({
                time_seconds: times,
                voltage_relative: previewSignal,
                sample_rate_hz: estimatedSampleRate,
                model: modelSelect.value,
                cleaned_data_confirmed: true,
                added_noise_snr_db:
                    noiseConditions[Number(noiseSlider.value)]
            })
        });

        let result;
        try {
            result = await response.json();
        } catch (error) {
            if (error.name === "AbortError") throw error;
            throw new Error("The server did not return an analysis response. Start BackEnd/app.py and open http://127.0.0.1:5000.");
        }
        if (!result || typeof result !== "object" || Array.isArray(result)) {
            throw new Error("The service did not return a valid analysis response. Please try again later.");
        }

        if (!response.ok) {
            throw new Error(
                result.error || "The signal-check service is unavailable. Please try again later."
            );
        }

        const outcome = describePrediction(result.prediction);
        prediction.textContent = outcome;
        resultMessage.textContent = "";

        setStatus("Analysis completed.");
        if (historyDialog.open) {
            loadHistory();
        }
    } catch (error) {
        prediction.textContent = "Analysis unavailable";

        let message = error.message;

        if (error.name === "AbortError") {
            message = "Analysis timed out. Check the Flask server.";
        } else if (error instanceof TypeError) {
            message =
                "Could not reach the classification service. " +
                "Check that Flask is running.";
        }

        resultMessage.textContent = message;
        setStatus(message, true);
    } finally {
        clearTimeout(timeout);

        busy = false;
        analyzeButton.textContent = "Analyze Signal";

        updateControls();
    }
});


// ---------- INITIAL PAGE STATE ----------

clearRecording();
setStatus("");

// ---------- CLEAN-DATA CONFIRMATION ----------
cleanedData.addEventListener("change", () => {
    if (!cleanedData.checked) {
        fileInput.value = "";
        clearRecording();
        setStatus("");
    } else {
        resetResult();
        setStatus("Ready to upload a cleaned CSV recording.");
    }
    updateControls();
});

// ---------- SIMPLE SIGNAL RESULTS ----------
function describePrediction(label) {
    if (typeof label !== "string") {
        throw new Error("The service did not return a signal type.");
    }
    const key = label.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (["normal", "normal_signal", "pure_sinusoidal"].includes(key)) {
        return "Normal signal";
    }
    const problems = {
        sag: "Voltage sag", voltage_sag: "Voltage sag",
        swell: "Voltage swell", voltage_swell: "Voltage swell",
        interruption: "Voltage interruption", voltage_interruption: "Voltage interruption",
        harmonic: "Harmonic distortion", harmonics: "Harmonic distortion",
        harmonic_distortion: "Harmonic distortion"
    };
    if (!Object.hasOwn(problems, key)) {
        throw new Error("The service returned an unsupported signal type.");
    }
    return "Problem detected: " + problems[key];
}

// ---------- VIEW SAVED ANALYSES ----------
function validateHistoryResponse(result) {
    const invalidResponse = "The service returned an invalid history response.";
    if (!result || !Array.isArray(result.history) || result.history.length > 20) {
        throw new Error(invalidResponse);
    }
    for (const record of result.history) {
        if (!record || !Number.isSafeInteger(record.id) || record.id < 1) {
            throw new Error(invalidResponse);
        }
        if (
            typeof record.analyzed_at_utc !== "string"
            || !Number.isFinite(Date.parse(record.analyzed_at_utc))
            || !["normal", "sag", "swell", "interruption", "harmonic_distortion"].includes(record.prediction)
            || !["random_forest", "svm"].includes(record.model)
        ) {
            throw new Error(invalidResponse);
        }
        if (
            typeof record.analysis_time_ms !== "number"
            || !Number.isFinite(record.analysis_time_ms)
            || record.analysis_time_ms < 0
            || ![null, 20, 30, 40].includes(record.added_noise_snr_db)
        ) {
            throw new Error(invalidResponse);
        }
    }
    if (typeof result.has_more !== "boolean") {
        throw new Error(invalidResponse);
    }
    const lastRecord = result.history[result.history.length - 1];
    const expectedCursor = result.has_more && lastRecord ? String(lastRecord.id) : null;
    if (result.next_before_id !== expectedCursor || (result.has_more && !lastRecord)) {
        throw new Error(invalidResponse);
    }
}

async function loadHistory(beforeId = null) {
    historyRequest?.abort();
    historyRows.replaceChildren();
    historyTableContainer.hidden = true;
    historyRecords = [];
    historyDownload.disabled = true;
    historyNextBeforeId = null;
    historyOlder.disabled = true;

    if (window.location.protocol === "file:") {
        historyStatus.textContent = "Open the app through the local server to view saved analyses.";
        return;
    }

    const controller = new AbortController();
    historyRequest = controller;
    historyRefresh.disabled = true;
    historyStatus.textContent = "Loading saved analyses...";
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
        const query = beforeId === null ? "" : `&before_id=${encodeURIComponent(beforeId)}`;
        const response = await fetch(`/api/history?limit=20${query}`, {
            signal: controller.signal,
            cache: "no-store"
        });
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.error || "History is unavailable. Please try again.");
        }
        validateHistoryResponse(result);
        if (controller.signal.aborted) {
            return;
        }

        const rows = result.history.map(record => {
            const row = document.createElement("tr");
            const values = [
                new Date(record.analyzed_at_utc).toLocaleString(),
                describePrediction(record.prediction),
                record.model === "random_forest" ? "Random Forest" : "SVM",
                record.added_noise_snr_db === null ? "Off" : `${record.added_noise_snr_db} dB`,
                `${Number(record.analysis_time_ms).toFixed(1)} ms`
            ];
            for (const value of values) {
                const cell = document.createElement("td");
                cell.textContent = value;
                row.appendChild(cell);
            }
            return row;
        });
        historyRows.replaceChildren(...rows);
        historyRecords = result.history;
        historyNextBeforeId = result.has_more ? result.next_before_id : null;
        historyOlder.disabled = historyNextBeforeId === null;
        historyDownload.disabled = rows.length === 0;
        historyTableContainer.hidden = rows.length === 0;
        historyStatus.textContent = rows.length === 0
            ? (beforeId === null
                ? "No saved analyses yet. Analyze a signal to add your first result."
                : "No older analyses were found. Select Refresh history for the newest results.")
            : `Showing ${rows.length} ${beforeId === null ? "recent" : "older"} saved ${rows.length === 1 ? "analysis" : "analyses"}. Newest first on this page.`;
    } catch (error) {
        if (historyRequest === controller) {
            historyStatus.textContent = error.name === "AbortError"
                ? "Loading history timed out. Select Refresh history to try again."
                : "Could not load history. Check the local server and select Refresh history to try again.";
        }
    } finally {
        clearTimeout(timeout);
        if (historyRequest === controller) {
            historyRequest = null;
            historyRefresh.disabled = false;
        }
    }
}

historyButton.addEventListener("click", () => {
    historyDialog.showModal();
    loadHistory();
});
historyRefresh.addEventListener("click", () => loadHistory());
historyOlder.addEventListener("click", () => {
    if (historyNextBeforeId !== null) {
        return loadHistory(historyNextBeforeId);
    }
});
historyDownload.addEventListener("click", () => {
    if (historyRecords.length === 0) {
        return;
    }
    const fields = [
        "id", "analyzed_at_utc", "prediction", "model",
        "added_noise_snr_db", "analysis_time_ms"
    ];
    const rows = historyRecords.map(record => fields.map(field => {
        const value = String(record[field] ?? "");
        return `"${value.replace(/"/g, '""')}"`;
    }).join(","));
    downloadCSV([fields.join(","), ...rows].join("\r\n"), "analysis_history.csv");
    historyStatus.textContent = "History CSV download started.";
});
historyClose.addEventListener("click", () => historyDialog.close());
historyDialog.addEventListener("close", () => {
    historyRequest?.abort();
    historyRequest = null;
    historyRecords = [];
    historyNextBeforeId = null;
    historyOlder.disabled = true;
    historyDownload.disabled = true;
    historyRefresh.disabled = false;
    historyButton.focus();
});

// ---------- EMAIL CONTACT PANEL ----------
function setContactOpen(open) {
    contactPanel.hidden = !open;
    contactButton.setAttribute("aria-expanded", String(open));
    if (open) contactClose.focus();
    else contactButton.focus();
}
contactButton.addEventListener("click", () => setContactOpen(contactPanel.hidden));
contactClose.addEventListener("click", () => setContactOpen(false));
document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !contactPanel.hidden) {
        setContactOpen(false);
    }
});
