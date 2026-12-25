"""The Job Tracker's pipeline on the engine: one run per company per day."""

from etl.domain.run import Pipeline

JOBS = Pipeline("jobs", stages=("extract", "transform", "load"), test_stops_after="transform")
