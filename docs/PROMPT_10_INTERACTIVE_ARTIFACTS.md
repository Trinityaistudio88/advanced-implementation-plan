# Prompt 10 — declarative interactive artifacts

The existing workspace-scoped, versioned document system now previews supported JSON artifacts without loading any executable code, HTML, remote resources, or credentials. Use MIME application/json and the explicit format trinity.artifact/1.

- Table: title, kind=table, columns (1–12 unique names), rows (0–200, each cell a primitive). Sort and filter locally.
- Checklist: title, kind=checklist, items (1–100, each label and checked boolean). Toggle and view progress locally.
- Calculator: title, kind=calculator, operation (sum, product, difference, ratio), inputs (2–8 named numeric values; exactly two for difference or ratio). No custom expressions. Division by zero and invalid/nonfinite results are refused.
- Preview changes are temporary and never submit actions, write memory, or alter saved content. A user can edit and explicitly save the JSON as a new version.
- The server rejects malformed marked JSON on save and refuses changing the MIME of an existing document; create a new name for a different format. Ordinary JSON and text still work. Historical MIME changes from older releases are not reconstructed.
- HTML is still text only. No arbitrary app execution, browsing, native device control, or production deployment is claimed.

Regression coverage includes bounded validation, reject script/capability fields, numeric safety, nonmutating sorting, tenant isolation, version saves and immutable MIME.
