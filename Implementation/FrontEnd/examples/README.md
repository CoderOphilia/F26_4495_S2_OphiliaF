# Bundled example recordings

These files let a fresh installation demonstrate the complete workflow without
generating a dataset or finding a compatible upload first. Confirm cleaned data,
open **Try an example recording**, choose an example and select **Load example**.
Then select a model and **Analyze Signal**. Loading alone does not classify or
save an analysis. Examples are served locally by Flask, with no external request.

## Generated examples

The five `synthetic_*.csv` files are the seed-42 generator's training examples
for normal, sag, swell, interruption and harmonic distortion. They are provided
to demonstrate behavior. Their successful classification is not an independent
accuracy estimate. See `Data/README.md` and the held-out evaluation reports.

## Measured examples and attribution

`plaid_1756_050ms.csv` and `plaid_1757_050ms.csv` are modified extracts from
actual measured voltage in PLAID records 1756 (compact fluorescent lamp) and
1757 (vacuum). Metadata identifies the CMU lab and August 2017 collection.
The source labels identify appliances, not normal/sag/swell/interruption/harmonic
distortion classes. No power-quality ground-truth labels are assigned here.

Credit: Medico, R., De Baets, L., Gao, J., Giri, S., Kara, E., Dhaene, T.,
Develder, C., Berges, M., and Deschrijver, D. (2020). *PLAID 2018*, version 2.
[Official dataset](https://doi.org/10.6084/m9.figshare.10084619.v2).
[CC BY 4.0 licence](https://creativecommons.org/licenses/by/4.0/).
[Measurement paper](https://doi.org/10.1038/s41597-020-0389-7).

Changes: select the second, voltage-in-volts column from the original headerless
30 kHz CSV; resample the entire 0.7-second recording to 6 kHz using
`scipy.signal.resample_poly(1, 5, window=('kaiser', 5.0), padtype='line')`;
extract the fixed 0.05-0.25-second window; divide by a fixed nominal peak of
`120 * sqrt(2)` volts; export 1,200 samples with relative timestamps.

Both source metadata entries specify 120 V equipment. Treat the fixed nominal
supply reference as an assumption, not an instrument calibration measurement.
No faults or noise were injected, no per-record peak normalization was used,
and the models were not retrained. Original CSV and prepared-file SHA-256
hashes, metadata, and conversion settings are in `provenance.json`.

The existing models predicted normal for the lamp and sag for the vacuum
window in the exploratory check. These are model outputs, not verified labels.
The broader local check used five recordings, three windows each and both
models; it demonstrated compatibility and history persistence, not fault accuracy.
