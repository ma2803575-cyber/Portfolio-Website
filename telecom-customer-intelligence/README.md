# Telecom Customer Intelligence — ML Capstone

An end-to-end machine learning study of a telecom customer base (Nile Connect), built as my ML & Data Analytics capstone. It answers four questions a telecom CEO actually asks: who is leaving, why the bill differs, who the customers really are, and which services sell together.

**Notebook:** `Mohamed_Ali_ML_Capstone.ipynb` — 8 parts, supervised and unsupervised learning, `random_state=42` throughout.

## What's inside

1. Data audit and cleaning (duplicates, missing values, inconsistent text, impossible values — one documented rule per problem)
2. Exploratory analysis (6 charts: churn by contract, tenure, support calls, bill by plan)
3. Regression — predicting the monthly bill (single variable vs multiple variables, coefficients, residual checks)
4. Classification — 7 models compared, confusion matrices, business cost of each error, feature importance
5. Fair comparison — stratified 5-fold CV, GridSearchCV vs RandomizedSearchCV, one final evaluation on a held-out test set, threshold tuning
6. Clustering and PCA — KMeans, Ward/average/complete HAC, DBSCAN, PCA, segment names and offers
7. Association rules — Apriori on service baskets (support, confidence, lift)
8. Executive report — findings, proof and actions for the CEO

## Key results

| Question | Result |
|---|---|
| Churn | 26% of customers left; tuned XGBoost finds 63% of leavers with 77% precision on 600 unseen customers (F1 0.69, 85.5% accuracy vs a 74% "nobody churns" baseline) |
| Money | A cost model puts the saving at about 130,000 EGP per 600 customers versus doing nothing (upper bound) |
| Billing | A linear model explains 96% of bill differences (R² 0.96, MAE 25 EGP); Premium adds ~290 EGP over Basic, each GB adds ~7 EGP |
| Segments | KMeans k=6 (silhouette 0.56), confirmed by Ward HAC and DBSCAN; PCA keeps 90% of the variance in 5 components with identical clusters (ARI 1.0) |
| Bundles | Apriori on 4,500 baskets gives 112 rules; the 3 strongest run at lift 6–13 (e.g. Intl_Calling → Roaming_Pack, confidence 92%) |

## How to run

The dataset is a course dataset and is **not** included here. Put these three files in the same folder as the notebook, then **Restart and Run All**:

```
customers.csv
usage_behavior.csv
service_transactions.csv
```

In Google Colab, uncomment the `files.upload()` line in the first code cell and upload the three CSVs when it asks.

**Requirements:** Python 3, pandas, numpy, matplotlib, seaborn, scikit-learn, xgboost, mlxtend (Apriori).

## Notes

- The data is one snapshot per customer: there is no monthly history, so the model cannot see usage dropping before someone leaves. The notebook lists the limits and the next steps at the end.
- The usage file covers 2,000 of the 3,000 customers, and two extreme clusters hold only 20 customers each, so those are treated as leads rather than facts.
- The one-page CEO report (PDF) is not part of this repository.
