-- =========================================================================
-- PetroHRA PostgreSQL Relational Database Schema Dump
-- Driver: PostgreSQL 16 (Local Server Hard Drive - PGlite)
-- Target Location: /tmp/petrohra-ed6-physical-test-YLwW2q/pg
-- Generated: 2027-01-01T03:22:43.304Z
-- =========================================================================

SELECT * FROM companies;
SELECT * FROM departments;
SELECT * FROM jobs;
SELECT * FROM segs;
SELECT * FROM workflow_cases;
SELECT * FROM corrective_actions;
SELECT * FROM exposure_complexes;
SELECT * FROM exposure_units;
SELECT * FROM exposure_jobs;
SELECT * FROM exposure_job_activities;
SELECT * FROM exposure_activity_exposures;
SELECT * FROM risk_levels;
SELECT * FROM risk_assessments;
SELECT * FROM risk_factor_results;
SELECT * FROM reference_values;
SELECT * FROM niosh_reference_tables;
SELECT * FROM vw_dim_org;
SELECT * FROM vw_fact_risk;
SELECT * FROM vw_fact_actions;
SELECT * FROM vw_fact_training_courses;
SELECT * FROM vw_dim_date;