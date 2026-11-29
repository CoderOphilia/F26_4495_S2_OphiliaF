# Local prototype completion checklist

Checked on 29 November 2026. This checklist covers the scoped local research
application. It does not certify an electrical installation or promise fault
accuracy on unseen equipment.

| Requirement | Implementation and evidence |
| --- | --- |
| Five signal classes and labelled generation | `BackEnd/signal_generator.py`, `generate_dataset.py`, `Data/README.md` |
| Ten features and two classifiers | `BackEnd/feature_extraction.py`, `train_models.py`, `Models/` |
| Train/validation/test separation and noise comparisons | `Research/README.md`, `Research/Results/`, `Models/` |
| CSV input, preview, noise control, prediction and download | `FrontEnd/`, 22 JavaScript regression checks |
| Flask validation and classification API | `BackEnd/app.py`, 31 Python regression checks |
| SQLite history, paging, refresh and export | `BackEnd/history.py`, frontend history dialog, HTTP restart verification |
| Immediate examples on a fresh installation | Five generated and two measured CSVs in `FrontEnd/examples/` |
| Measured-recording compatibility check | `Research/MeasuredData/`, including source credit, preparation and unknown-label limits |
| Reproducible final workflow verification | `BackEnd/verify_application.py`, `Research/Verification/final_http_workflow.json` |
| Local run and presentation instructions | `BackEnd/README.md`, `Research/DemoGuide.md` |

The local prototype workflow is implemented and checked. Independently labelled
field validation remains future research. Login, hosted deployment and live
hardware acquisition are outside the implemented local scope. The contact
address is a demonstration email link, not a staffed service.

Before academic submission, the student still needs to review the final report,
record the demonstration, confirm actual personal work hours, include the
required assistance disclosure, and submit through the professor's required
locations. Those personal submission steps are separate from app completion.
