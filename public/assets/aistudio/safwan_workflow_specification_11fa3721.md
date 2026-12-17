# ARTFLOW: Marketing Workflow Initiation & Specification Guide
**Target System:** Zad Holding Packaging Management Platform  
**Primary Initiator Role:** Marketing Executive (`Safwan Asif`)  
**Scope:** Workflow Types, Channels, Entry Options, and Initiation Schema  

---

## 1. Executive Summary & Permission Rules

The **ARTFLOW** platform manages packaging artwork and proof approvals across Zad Holding subsidiaries (QFM, QBake, Dandy, Al-Maha). 

* **Initiator Control:** Only users assigned the **`Marketing`** role or **`Admin`** role can create and initiate new workflows.
* **Reviewer Gates:** Departments such as *Design Studio*, *Quality Assurance*, *Arabic Translation*, and *Production* act as gate reviewers and approvers—they do not initiate master workflows.

---

## 2. Workflow Types (`workflowType`) & Lifecycle Routing

When Safwan initiates a new project via the 5-step wizard (`AddWorkflowDrawer.tsx`), he must select one of four core workflow types. Each type determines how the job is routed through the state machine:

### A. Artwork (`workflowType: 'artwork'`)
* **Purpose:** Creating brand-new master packaging artwork or major structural modifications from scratch.
* **Subtype Selection (`artworkSubtype`):** `'New'` or `'Modify'`.
* **State Machine Routing:**
  1. Starts at `subStatus: 'awaiting_design_upload'`.
  2. **Bypasses immediate stakeholder review.** The task is routed directly to the **Design Studio** (Nazir Abbas) to create and attach the initial artwork files (`v.1`).
  3. Once Design uploads the file, the workflow automatically transitions to `subStatus: 'in_parallel_review'` and alerts all selected stakeholder departments.

### B. Digital Proof (`workflowType: 'digital_proof'`)
* **Purpose:** Reviewing supplier-submitted digital proofs (PDF/renders) for pre-press compliance before printing plates.
* **Subtype Selection (`proofSubtype`):** `'New'` or `'Revision'`.
* **State Machine Routing:**
  * Bypasses internal design creation.
  * Starts immediately at `subStatus: 'in_parallel_review'`.
  * Dispatched simultaneously to all selected review departments.

### C. Cromalin Proof (`workflowType: 'cromalin'`)
* **Purpose:** Hard-copy color calibration and color-matching proof validation against approved brand pantones and color targets.
* **State Machine Routing:**
  * Starts immediately at `subStatus: 'in_parallel_review'`.
  * Focuses on color separation accuracy and supplier print calibration.

### D. Cylinder Proof (`workflowType: 'cylinder_proof'`)
* **Purpose:** Gravure cylinder engraving verification, dieline dimensions, seal orientation, and mechanical print run feasibility.
* **State Machine Routing:**
  * Starts immediately at `subStatus: 'in_parallel_review'`.
  * Requires strict technical validation by Production & Quality before commercial cylinder etching.

---

## 3. Artwork Channels (`artworkChannel`)

Every project must be classified into one of four operational channels:
1. **Packaging & Labels** (Primary packaging, bottles, pouches, cartons, SKU labels).
2. **P.O.S.M** (Point-of-Sale Materials: display stands, wobblers, shelf strips, posters).
3. **Branding** (Brand identity guidelines, corporate livery, fleet branding, staff uniforms).
4. **Miscellaneous** (Security holograms, tamper seals, custom stickers, export tags).

---

## 4. Complete Initiation Data Schema (`initiateWorkflow` Payload)

Below is the complete data structure required to successfully initialize a workflow in the engine (`src/lib/workflowEngine.ts`):

```json
{
  "workflowType": "artwork | digital_proof | cromalin | cylinder_proof",
  "artworkSubtype": "New | Modify (Optional, required if workflowType is artwork)",
  "proofSubtype": "New | Revision (Optional, required if workflowType is digital_proof)",
  "priority": "Normal | High | Urgent",
  "packSize": "String (e.g. '1.8 L', '750 ml', '5 Kg')",
  "stageVersion": "v.1",
  "itemDescription": "String (Full SKU description, e.g. 'AL RAI CANOLA OIL 6 X 1.8 L')",
  "supplierName": "String (e.g. 'Gulf Packaging & Printing Co.')",
  "itemCode": "String (SKU Item Code, e.g. 'FGOFR118')",
  "brand": "String (e.g. 'AL RAI', 'ZAIN', 'LULU', 'QFM')",
  "company": "Zad Holding",
  "artworkChannel": "Packaging & Labels | P.O.S.M | Branding | Miscellaneous",
  "productCategory": "String (e.g. 'Flour', 'Oil', 'Bakery')",
  "selectedReviewDepts": ["Quality", "Arabic", "Production", "Marketing"],
  "assignedApprovers": {
    "Quality": {
      "userId": "usr_qa_qfi",
      "userName": "Hariharan Narayana",
      "email": "hariharan@qfi.qa"
    },
    "Arabic": {
      "userId": "usr_ara",
      "userName": "Shadi",
      "email": "shadi@zad.qa"
    }
  },
  "attachmentFileName": "Zain_Oil_5L_Proof_v1.pdf",
  "attachmentLink": "https://zadholding.sharepoint.com/proofs/Zain_Oil_5L_Proof_v1.pdf",
  "remarks": "Initial briefing notes for review gates."
}
```

---

## 5. Automated Post-Initiation Triggers

When Safwan submits the initiation form, the engine executes the following actions automatically:
1. **Workflow Generation:** Creates a unique reference code (`WF-2026-XXX`) and computes the target `dueDate` based on priority SLAs (Urgent = 12h, High = 24h, Normal = 48h).
2. **Persistence:** Saves to client `localStorage` and asynchronously syncs to the server JSON backend (`/api/workflows`).
3. **SKU Auto-Registration:** Automatically registers new SKUs into the Master SKU product list if initiated as a new product.
4. **Audit Logging:** Creates an immutable audit trail entry (`addAuditLog`).
5. **Email & In-App Dispatch:** Triggers in-app alerts and dispatches HTML notification emails directly via Gmail SMTP (`qfirestaurantchannel@gmail.com`) to the assigned department reviewers.
6. **Google Sheets Sync:** Forwards the row data to the connected Google Spreadsheet (`approval_master` tab via Apps Script webhook).
