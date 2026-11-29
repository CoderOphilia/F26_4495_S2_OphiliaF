# Exploratory measured-voltage check

The frozen application was checked on 26 November 2026 with actual measured
voltage from five public PLAID recordings: 1756 (compact fluorescent lamp),
1757 (vacuum), 1768 (coffee maker), 1795 (incandescent bulb) and 1805 (water
kettle). These were supplied by the published dataset, not collected by the
student. Source metadata identifies one CMU lab and August 2017 collection.

## Source and preparation

Credit: Medico, R., De Baets, L., Gao, J., Giri, S., Kara, E., Dhaene, T.,
Develder, C., Berges, M., and Deschrijver, D. (2020). *PLAID 2018*, version 2.
[Official dataset](https://doi.org/10.6084/m9.figshare.10084619.v2),
[CC BY 4.0 licence](https://creativecommons.org/licenses/by/4.0/),
[measurement paper](https://doi.org/10.1038/s41597-020-0389-7).

The CSVs in `examples/` are modified voltage extracts. The original headerless
files contain current and voltage at 30 kHz. Only the second column, voltage,
was used. Source ZIP entries passed CRC checks; original CSV SHA-256 hashes
and published metadata are preserved in `measured_results.json`.

The entire 0.7-second source recording was anti-alias resampled to 6 kHz using
`scipy.signal.resample_poly(up=1, down=5, window=('kaiser', 5.0), padtype='line')`.
Three fixed, nonoverlapping 0.2-second windows start at 0.05, 0.25 and 0.45
seconds. Each contains 1,200 samples with relative timestamps. Voltage was
divided by `120 * sqrt(2)`: a fixed nominal peak derived from the selected
120 V appliance metadata. This is a nominal-reference assumption, not an
instrument calibration measurement. No per-record peak normalization, noise
injection, artificial faults or model retraining was used.

## Observed results

All 15 prepared windows were accepted by the Flask API with both saved models:
30 analyses. A private SQLite database retained all results after a server
restart. An unconverted 30 kHz request was rejected. The serving model checksum
remained unchanged. Both models predicted normal for 14 windows and sag for
the first vacuum window. See [prediction_summary.csv](prediction_summary.csv),
[full evidence](measured_results.json), and [waveform plot](measured_waveforms.png).

**These are predictions, not confirmed fault labels.** PLAID appliance names
do not provide ground truth for this project's five power-quality classes.
Accuracy and F1 cannot be calculated from these examples. The 15 windows are
correlated samples from five recordings at one site, not 15 independent devices
or a representative field benchmark. Model agreement does not establish correctness.

## Try them in the app

Run `python BackEnd/app.py`, confirm cleaned data, then upload one of the CSVs
in this folder. Two of these windows are also available directly under
**Try an example recording** as **Lamp voltage** and **Vacuum voltage**.
Choose a model and click **Analyze Signal**. Use **View history** to see the
saved summary. The app does not acquire live readings from an appliance.

For broader field validation, collect independently labelled events with a
documented nominal voltage, instrument and sampling rate; split evaluation
by source recording/site; and compare predictions to those labels. The
current measured check establishes compatibility and persistence only.
