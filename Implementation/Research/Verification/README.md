# Application verification - 22 November 2026

An isolated Windows Python 3.13.2 virtual environment was created and the
documented six pinned requirements were installed from scratch. `pip check`
reported no broken requirements. The application loaded its existing trusted
scikit-learn 1.6.1 model bundle without retraining.

| Check | Observed outcome |
| --- | --- |
| Python regression suite | 31 tests passed, including three research checks |
| JavaScript regression suite | 18 tests passed |
| Real HTTP workflow | All five analytical CSV classes classified correctly with both models |
| Resource serving | HTML, CSS and script served by Flask |
| Invalid requests | Rejected; no extra history records saved |
| History pagination | Two pages of five, ten distinct IDs |
| Persistence | All ten records remained after terminating and restarting the server process |
| Frontend handlers against live HTTP | Five generated CSVs with both models, 40 dB preview, short-file blocking, clear on unchecked confirmation |
| In-app browser | Empty history, refresh after eleven analyses, populated rows and enabled export control observed |

The frontend handler check executes the actual `script.js` using DOM/canvas
stubs and real HTTP requests. It is not a graphical browser test. The in-app
browser's file-chooser automation timed out, so a fresh manual file upload
through that browser was not verified in this pass. The parsed CSV workflow
and predictions were independently verified by the handler and HTTP checks.
The existing regression tests exercise CSV export content; a new browser file
download was not performed. Cross-browser/mobile hardware testing remains
outside this recorded pass.

[HTTP evidence](http_workflow.json) includes model hash and individual
predictions. [Browser screenshot](history_browser.jpg) shows the saved summaries.
Verification used private temporary databases. The user's application history
and serving model bundle were preserved. Times in the screenshot include
cold model loading and are not a controlled performance benchmark.

Re-run the non-UI checks from `Implementation`:

```bash
python -m pip check
python -m unittest discover -s BackEnd/tests -v
node --test FrontEnd/tests/history.test.cjs
python BackEnd/verify_application.py
```

The HTTP verifier creates a private temporary database, launches two local
server processes in sequence and removes its database afterwards. It needs
permission to open local loopback sockets. Its checks do not retrain models.

## Completion pass - 29 November 2026

The existing Python suite passed all 31 tests. The expanded JavaScript suite
passed all 22 tests, including guarded example loading, shared CSV validation,
error recovery, provenance clearing and checksums for the seven bundled assets.

The updated HTTP verifier served all seven bundled CSVs, checked their hashes,
and classified each with both models, in addition to the ten analytical class
checks. All 24 saved summaries survived a separate server restart. Invalid
requests added no records. The model bundle was unchanged. See
[final HTTP evidence](final_http_workflow.json).

The in-app browser successfully loaded a generated normal example and a measured
vacuum example, drew the waveform, classified them, switched models, adjusted
the noise control and displayed the saved results in history. Signal and shown
history download controls reported successful initiation; exported content is
covered by regression checks. Downloaded browser file bytes were not inspected.
The page fit a 390-pixel viewport without horizontal overflow; this is responsive
emulation, not testing on a physical phone. See [observed result](final_browser.jpg).

The native file chooser limitation from the earlier pass remains; the new
built-in examples exercise the same CSV parsing and loading function through
actual browser controls. This pass used a separate test history database and
preserved the user's saved analyses. Measured examples have unknown ground-truth
fault labels; these checks do not establish real-world classification accuracy.
