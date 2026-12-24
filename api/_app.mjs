// src/domain.ts
var mediaTypes = [
  "image/jpeg",
  "image/png",
  "application/pdf"
];
var categories = ["Labels", "Branding", "POSM", "Misc"];
var departments = [
  "Design",
  "Quality",
  "Arabic",
  "Production",
  "Marketing",
  "Supplier",
  "Procurement"
];
var DEFAULT_DEPT_REVIEWERS = {
  Design: "Nazir Abbas",
  Quality: "Quality",
  Arabic: "Shadi"
};
function isInternalDesignName(name) {
  if (!name) return false;
  const norm = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return norm === "design" || norm === "design studio" || norm === "nazir" || norm === "nazir abbas" || norm === "design nazir abbas" || norm === "design nazir" || norm === "designer";
}
var hour = 36e5;
var day = 24 * hour;
function workflowStart(p) {
  return p.workflow?.historical ? p.received ?? p.registered : p.registered;
}
function current(item) {
  return item.versions.at(-1);
}
function complete(item) {
  return !!current(item)?.gates.length && current(item).gates.every((g) => g.status === "Approved");
}
function stage(p) {
  if (p.state) return p.state;
  if (p.closed) return "Closed";
  if (p.items.some((i) => current(i)?.gates.some((g) => g.status === "Rejected")))
    return "Rework";
  if (p.items.some((i) => current(i)?.gates.some((g) => g.status === "Pending")))
    return "In review";
  return p.items.every(complete) ? "Sign-off" : "New requests";
}
function actions(p) {
  if (p.closed || p.state) return [];
  const pending = [];
  const marketing = (start, item) => pending.push({
    project: p,
    item,
    gate: { owner: "Marketing", status: "Pending", start, due: p.deadline }
  });
  for (const item of p.items) {
    const v = current(item);
    if (!v) {
      if (p.workflow?.workflowType === "artwork") {
        pending.push({
          project: p,
          item,
          gate: {
            owner: "Design",
            status: "Pending",
            start: workflowStart(p),
            due: p.deadline,
            reviewer: p.workflow.assignedApprovers?.Design?.userName || "Nazir Abbas"
          }
        });
      } else if (p.workflow?.subStatus === "awaiting_supplier_upload") {
        pending.push({ project: p, item, gate: { owner: "Supplier", reviewer: p.supplier, status: "Pending", start: workflowStart(p), due: p.deadline } });
      } else {
        marketing(workflowStart(p), item);
      }
      continue;
    }
    for (const gate of [...v.gates, v.correction])
      if (gate?.status === "Pending") pending.push({ project: p, item, gate });
  }
  if (stage(p) === "Sign-off")
    marketing(
      p.signed ?? Math.max(
        ...p.items.flatMap(
          (i) => current(i).gates.map((g) => g.end ?? p.registered)
        )
      )
    );
  return pending.sort(
    (a, b) => a.gate.due - b.gate.due || a.gate.start - b.gate.start
  );
}
function requireValid(ok, message) {
  if (!ok) throw new Error(message);
}
function defaultReviewerName(owner, project, gate) {
  return DEFAULT_DEPT_REVIEWERS[owner] || gate?.reviewer?.trim() || project?.workflow?.assignedApprovers?.[owner]?.userName?.trim() || owner;
}
function apply(previous, c, operator, now = Date.now()) {
  const f = c.fields;
  const value = (key2) => typeof f[key2] === "string" ? f[key2].trim().slice(0, 200) : "";
  const required = (key2) => {
    const v2 = value(key2);
    requireValid(v2, "Missing " + key2);
    return v2;
  };
  const time = (key2, min, max = now) => {
    const n = Date.parse(required(key2) + "+03:00");
    requireValid(
      Number.isFinite(n) && n >= min && n <= max,
      "Check " + key2 + " time in Qatar"
    );
    return n;
  };
  const log = (p2, label, at = now, item2, version) => p2.log.push({ label, at, recorded: now, operator, item: item2, version });
  if (c.kind === "create") {
    const category = required("category");
    requireValid(categories.includes(category), "Invalid category");
    const rawDeliverables = value("deliverables") || value("packSize") || "Master artwork";
    const items = rawDeliverables.split(",").map((s) => s.trim()).filter(Boolean);
    requireValid(
      items.length && new Set(items).size === items.length,
      "Enter distinct deliverables"
    );
    const meta = c.meta;
    if (meta?.attachmentLink) {
      requireValid(
        URL.canParse(meta.attachmentLink) && new URL(meta.attachmentLink).protocol === "https:",
        "Enter an HTTPS attachment link"
      );
    }
    const priority = meta?.priority === "Urgent" || meta?.priority === "High" ? meta.priority : "Normal";
    const slaHours = priority === "Urgent" ? 12 : priority === "High" ? 24 : 48;
    const received = value("received") ? time("received", 1) : now;
    const historical = meta?.historical === true;
    const deadline = value("deadline") ? time("deadline", historical ? received + 1 : now + 1, Infinity) : now + slaHours * hour;
    const id = crypto.randomUUID();
    const year = new Date(now + 3 * hour).getUTCFullYear();
    const refSeq = String(parseInt(id.slice(0, 4), 16) % 900 + 100);
    const referenceCode = meta?.referenceCode || `WF-${year}-${refSeq}`;
    const wfType = meta?.workflowType;
    const depts = (meta?.selectedReviewDepts?.length ? meta.selectedReviewDepts : c.owners ?? []).filter((o) => departments.includes(o));
    const waitingForSupplier = !!wfType && wfType !== "artwork" && meta?.subStatus === "awaiting_supplier_upload";
    if (waitingForSupplier) {
      requireValid(!c.file && !meta?.attachmentLink && !!value("supplier"), "Choose a supplier and leave the proof empty to wait for upload.");
    }
    const isParallelProof = !!wfType && !waitingForSupplier && (wfType !== "artwork" || meta?.designFirst !== true && (!!c.file || !!meta?.attachmentLink));
    const reviewAt = historical && isParallelProof && value("review") ? time("review", received) : historical ? received : now;
    if (isParallelProof) {
      requireValid(
        deadline > reviewAt,
        "Deadline must follow the review request."
      );
      requireValid(
        new Set(depts).size === depts.length,
        "Duplicate review department."
      );
      requireValid(depts.length > 0, "Select at least one review department");
    }
    const proofLabelMap = {
      artwork: "Artwork",
      digital_proof: "Digital Proof",
      cromalin: "Cromalin Proof",
      cylinder_proof: "Cylinder Proof"
    };
    if (c.additionalFiles !== void 0) {
      requireValid(
        Array.isArray(c.additionalFiles) && c.additionalFiles.length <= 9 && (!c.additionalFiles.length || wfType && c.file) && c.additionalFiles.every(
          (f2) => typeof f2.name === "string" && f2.name.trim() && typeof f2.data === "string"
        ),
        "Invalid workflow attachments"
      );
    }
    const isArtwork = wfType === "artwork";
    const isNewArtwork = isArtwork && meta?.artworkSubtype === "New";
    const isRevisionProof = wfType === "digital_proof" && meta?.proofSubtype === "Revision";
    if (isRevisionProof) {
      requireValid(
        c.file || meta?.attachmentLink,
        "Attach the revised Digital Proof or provide an HTTPS link."
      );
    }
    const rawSupplier = value("supplier");
    requireValid(
      isArtwork || !isInternalDesignName(rawSupplier),
      "Design \xB7 Nazir Abbas is an internal stage owner, not an external supplier."
    );
    const rawIntended = (value("intendedSupplier") || meta?.intendedSupplier || "").trim().slice(0, 200);
    const intendedSupplier = rawIntended && !isInternalDesignName(rawIntended) ? rawIntended : void 0;
    const assignedSupplier = isArtwork && isInternalDesignName(rawSupplier) ? "" : rawSupplier;
    const mergedApprovers = meta?.assignedApprovers || isArtwork ? {
      ...meta?.assignedApprovers || {},
      ...isArtwork ? {
        Design: meta?.assignedApprovers?.Design || {
          userId: "usr_des_nazir",
          userName: "Nazir Abbas",
          email: "nazir@zad.qa"
        }
      } : {}
    } : void 0;
    const sharedFileId = wfType && c.file ? crypto.randomUUID() : void 0;
    const cleanRemarks = (typeof meta?.remarks === "string" ? meta.remarks.trim() : "") || value("remarks") || void 0;
    const p2 = {
      id,
      title: required("title"),
      company: value("company"),
      brand: value("brand"),
      sku: value("sku"),
      supplier: assignedSupplier,
      urgent: f.urgent === "on" || priority === "Urgent" || priority === "High",
      category,
      registered: Math.floor(now / 1e3) * 1e3,
      received,
      deadline,
      items: items.map((name) => ({
        name,
        versions: isParallelProof ? [
          {
            at: received,
            type: proofLabelMap[wfType] + (meta?.proofSubtype ? ` (${meta.proofSubtype})` : ""),
            ...sharedFileId ? {
              file: sharedFileId,
              image: c.file?.startsWith("data:image/"),
              thumbnail: !!c.thumb
            } : {},
            ...meta?.sharedFrom?.artworkVersion ? { artworkVersion: meta.sharedFrom.artworkVersion } : {},
            gates: depts.map((owner) => ({
              owner,
              start: reviewAt,
              due: deadline,
              status: "Pending",
              reviewer: mergedApprovers?.[owner]?.userName
            }))
          }
        ] : []
      })),
      log: [],
      ...wfType ? {
        workflow: {
          historical,
          workflowType: wfType,
          artworkSubtype: meta?.artworkSubtype,
          proofSubtype: meta?.proofSubtype,
          previousId: meta?.previousId,
          baseVersion: typeof meta?.baseVersion === "number" && meta.baseVersion > 0 ? meta.baseVersion : void 0,
          intendedSupplier: isNewArtwork ? intendedSupplier : void 0,
          sharedFrom: meta?.sharedFrom,
          priority,
          packSize: meta?.packSize || value("packSize") || void 0,
          subcategory: value("subcategory"),
          packaging: value("packaging"),
          stageVersion: meta?.stageVersion || "v.1",
          productCategory: meta?.productCategory || value("productCategory") || void 0,
          artworkChannel: meta?.artworkChannel || category,
          subStatus: isParallelProof ? "in_parallel_review" : waitingForSupplier ? "awaiting_supplier_upload" : "awaiting_design_upload",
          referenceCode,
          selectedReviewDepts: depts,
          assignedApprovers: mergedApprovers,
          additionalAttachments: c.additionalFiles?.map((f2) => ({
            id: crypto.randomUUID(),
            name: f2.name
          })),
          attachmentId: sharedFileId,
          attachmentFileName: meta?.attachmentFileName,
          attachmentLink: meta?.attachmentLink,
          remarks: cleanRemarks,
          initiator: operator
        }
      } : {}
    };
    if (wfType === "digital_proof") {
      log(
        p2,
        p2.supplier ? `Supplier shared the digital proof \xB7 ${p2.supplier}` : "Supplier shared the digital proof",
        p2.received
      );
      log(p2, "Procurement shared with marketing for review", p2.received);
      log(
        p2,
        isParallelProof ? `Marketing requested review \xB7 ${depts.join(", ")}` : "Marketing requested review",
        p2.received,
        0,
        isParallelProof ? 1 : void 0
      );
    } else if (wfType === "artwork") {
      log(p2, "Marketing initiated", p2.received);
      log(p2, `Project registered \xB7 ${referenceCode}`, p2.received);
      if (p2.sku) log(p2, `SKU registered \xB7 ${p2.sku}`, p2.received);
      if (!isParallelProof) {
        const designer = meta?.assignedApprovers?.Design?.userName || "Nazir Abbas";
        log(p2, `Routed to Design Studio \xB7 ${designer}`, p2.received);
      } else {
        log(
          p2,
          `Marketing requested review \xB7 ${depts.join(", ")}`,
          reviewAt,
          0,
          1
        );
      }
    } else {
      log(p2, "Procurement request received", p2.received);
      log(
        p2,
        wfType ? `Project registered \xB7 ${referenceCode}` : "Project registered"
      );
      if (p2.sku) log(p2, `SKU registered \xB7 ${p2.sku}`);
      if (waitingForSupplier) {
        log(p2, "Proof requested \xB7 " + p2.supplier, received);
      } else if (isParallelProof) {
        log(p2, `Review requested \xB7 ${depts.join(", ")}`, reviewAt, 0, 1);
      }
    }
    if (p2.workflow?.remarks) {
      log(p2, `Briefing \xB7 ${p2.workflow.remarks}`, p2.received);
    }
    return p2;
  }
  requireValid(
    previous && !previous.state && (!previous.closed || c.kind === "revise" && previous.workflow?.workflowType === "artwork" && !!previous.signed),
    "Project unavailable"
  );
  const p = structuredClone(previous);
  requireValid(
    c.revision === p.log.length,
    "Project changed. Refresh before continuing."
  );
  const idx = c.item ?? 0, item = p.items[idx];
  requireValid(item, "Select a deliverable");
  const v = current(item);
  if (c.kind === "revise") {
    requireValid(
      p.workflow?.workflowType === "artwork" && !!previous.signed,
      "Master Artwork can only be revised after sign-off."
    );
    const owners = c.owners;
    requireValid(
      owners?.length && new Set(owners).size === owners.length && owners.every((o) => departments.includes(o)),
      "Choose review departments"
    );
    const minAt = Math.max(previous.signed, v?.at ?? 0, p.received ?? p.registered);
    const rawArtwork = value("artwork");
    const rawReview = value("review");
    const at = rawArtwork && rawArtwork !== "auto" ? time("artwork", minAt) : rawReview && rawReview !== "auto" ? Math.max(minAt, time("review", minAt)) : value("received") ? time("received", minAt) : Math.max(now, minAt);
    const start = !rawReview || rawReview === "auto" ? at : time("review", at);
    requireValid(start <= now, "Review requested cannot be in the future (Qatar time).");
    const slaHours = p.workflow.priority === "Urgent" ? 12 : p.workflow.priority === "High" ? 24 : 48;
    const rawDue = value("due") || value("deadline");
    const due = !rawDue || rawDue === "auto" ? start + slaHours * hour : value("due") ? time("due", start + 1, Infinity) : time("deadline", start + 1, Infinity);
    requireValid(
      c.file || c.meta?.attachmentLink || value("reuse") === "on",
      "Upload a revised Master Artwork file or provide an HTTPS link."
    );
    const nextVersion = displayVersion(p, item.versions.length + 1);
    const proof = {
      at,
      type: "Artwork (Revision)",
      gates: owners.map((owner) => ({
        owner,
        start,
        due,
        status: "Pending",
        reviewer: defaultReviewerName(owner, p)
      }))
    };
    if (c.file) {
      proof.file = crypto.randomUUID();
      proof.image = c.file.startsWith("data:image/");
      proof.thumbnail = !!c.thumb;
    } else if (value("reuse") === "on") {
      proof.file = v?.file || p.workflow.attachmentId;
      proof.image = v?.image;
      proof.thumbnail = v?.thumbnail;
    }
    item.versions.push(proof);
    p.signed = void 0;
    p.communicated = void 0;
    p.closed = void 0;
    p.workflow.subStatus = "in_parallel_review";
    if (c.meta?.attachmentLink) p.workflow.attachmentLink = c.meta.attachmentLink;
    if (value("remarks")) p.workflow.remarks = value("remarks");
    log(p, `Master artwork revision submitted \xB7 v.${nextVersion}`, at, idx, item.versions.length);
    log(p, "Review requested \xB7 " + owners.join(", "), start, idx, item.versions.length);
    return p;
  }
  if (c.kind === "upload") {
    requireValid(
      !v || v.correction?.status === "Pending",
      "Revision not requested"
    );
    const owners = c.owners;
    requireValid(
      owners?.length && new Set(owners).size === owners.length && owners.every((o) => departments.includes(o)),
      "Choose review departments"
    );
    const rawArtwork = value("artwork");
    const at = !rawArtwork || rawArtwork === "auto" ? Math.max(now, v?.correction?.start ?? p.received ?? p.registered) : time("artwork", v?.correction?.start ?? p.received ?? p.registered);
    const rawReview = value("review");
    const start = !rawReview || rawReview === "auto" ? at : time("review", 1, Infinity);
    requireValid(
      start >= at,
      "Review requested cannot be before artwork received."
    );
    requireValid(
      start <= now,
      "Review requested cannot be in the future (Qatar time)."
    );
    const slaHours = p.workflow?.priority === "Urgent" ? 12 : p.workflow?.priority === "High" ? 24 : 48;
    const rawDue = value("due");
    const due = !rawDue || rawDue === "auto" ? start + slaHours * hour : time("due", 1, Infinity);
    requireValid(
      due > start,
      "Review deadline must be after the review request."
    );
    if (v?.correction) {
      v.correction.end = at;
      v.correction.status = "Approved";
      log(p, "Correction received", at, idx, item.versions.length);
    }
    const proofType = value("proof") || v?.type || (p.workflow?.workflowType === "artwork" ? "Artwork" : "Digital proof");
    const proof = {
      at,
      type: proofType,
      gates: owners.map((owner) => ({
        owner,
        start,
        due,
        status: "Pending",
        reviewer: p.workflow?.assignedApprovers?.[owner]?.userName
      })),
      ...p.workflow?.sharedFrom ? { artworkVersion: p.workflow.sharedFrom.artworkVersion } : {}
    };
    if (c.file) {
      proof.file = crypto.randomUUID();
      proof.image = c.file.startsWith("data:image/");
      proof.thumbnail = !!c.thumb;
    }
    if (!v && !c.file && f.reuse === "on") {
      requireValid(p.workflow?.attachmentId, "No captured file available.");
      proof.file = p.workflow.attachmentId;
      proof.image = /\.(jpe?g|png)$/i.test(
        p.workflow.attachmentFileName || ""
      );
    }
    const rawUploadLink = typeof c.meta?.attachmentLink === "string" ? c.meta.attachmentLink.trim() : value("link");
    if (rawUploadLink) {
      requireValid(
        URL.canParse(rawUploadLink) && new URL(rawUploadLink).protocol === "https:",
        "Enter a valid HTTPS link."
      );
    }
    item.versions.push(proof);
    if (p.workflow) {
      p.workflow.subStatus = "in_parallel_review";
      p.workflow.selectedReviewDepts = [...owners];
      if (rawUploadLink) p.workflow.attachmentLink = rawUploadLink;
    }
    log(
      p,
      (v ? "Revision" : "Proof") + (c.file ? " uploaded" : " registered"),
      at,
      idx,
      item.versions.length
    );
    log(
      p,
      "Review requested \xB7 " + owners.join(", "),
      start,
      idx,
      item.versions.length
    );
  } else if (c.kind === "decision") {
    const gate = v?.gates.find(
      (g) => g.owner === f.owner && g.status === "Pending"
    );
    requireValid(gate && v, "Review unavailable");
    const rawResponse = value("response");
    const at = !rawResponse || rawResponse === "auto" ? Math.max(now, gate.start) : time("response", gate.start);
    requireValid(
      f.status === "Approved" || f.status === "Rejected",
      "Invalid decision"
    );
    gate.end = at;
    gate.status = f.status;
    gate.reviewer = value("reviewer") || defaultReviewerName(gate.owner, previous, gate);
    gate.operator = operator;
    gate.comment = value("comment");
    if (c.file)
      gate.evidence = {
        id: crypto.randomUUID(),
        name: value("evidenceName") || "Decision attachment"
      };
    log(
      p,
      gate.owner + " " + f.status.toLowerCase() + " \xB7 " + gate.reviewer + (value("comment") ? " \u2014 " + value("comment") : ""),
      at,
      idx,
      item.versions.length
    );
    if (f.status === "Rejected") {
      const owner = required("correction");
      requireValid(departments.includes(owner), "Invalid correction owner");
      const rawSent = value("sent");
      const start = !rawSent || rawSent === "auto" ? Math.max(at, ...v.gates.map((g) => g.end ?? 0)) : time("sent", at);
      requireValid(
        v.gates.every((g) => !g.end || g.end <= start),
        "Correction cannot predate another recorded decision"
      );
      for (const g of v.gates)
        if (g.status === "Pending") {
          g.status = "Cancelled";
          g.end = start;
        }
      const rawDue = value("due");
      const due = !rawDue || rawDue === "auto" ? start + 2 * day : time("due", start + 1, Infinity);
      v.correction = {
        owner,
        start,
        due,
        status: "Pending"
      };
      log(
        p,
        "Correction requested \xB7 " + owner,
        start,
        idx,
        item.versions.length
      );
    }
  } else if (c.kind === "sign" && stage(p) === "Sign-off" && !p.signed) {
    const rawSigned = value("signed");
    p.signed = !rawSigned || rawSigned === "auto" ? Math.max(now, actions(p)[0].gate.start) : time("signed", actions(p)[0].gate.start);
    log(p, "Final sign-off", p.signed);
  } else if (c.kind === "close" && p.signed && stage(p) === "Sign-off") {
    const rawCommunicated = value("communicated");
    p.communicated = !rawCommunicated || rawCommunicated === "auto" ? Math.max(now, p.signed) : time("communicated", p.signed);
    p.closed = p.workflow?.historical ? p.communicated : now;
    log(p, "Approval communicated to Procurement", p.communicated);
    log(p, "Ticket closed", p.closed);
  } else if (c.kind === "cancel") {
    const reason = value("reason");
    p.state = "Cancelled";
    for (const item2 of p.items) {
      for (const ver of item2.versions) {
        for (const g of ver.gates) {
          if (g.status === "Pending") {
            g.status = "Cancelled";
            g.end = now;
          }
        }
        if (ver.correction?.status === "Pending") {
          ver.correction.status = "Cancelled";
          ver.correction.end = now;
        }
      }
    }
    log(
      p,
      reason ? `Workflow cancelled \xB7 ${reason}` : "Workflow cancelled",
      now
    );
  } else throw new Error("Invalid workflow transition");
  return p;
}
function canDeleteProject(p, allProjects = []) {
  if (p.signed || p.communicated || p.closed) {
    return {
      ok: false,
      reason: "Signed or closed workflows cannot be deleted. Keep the record for audit history."
    };
  }
  if (p.workflow?.sharedFrom?.artworkId || p.workflow?.previousId || (p.workflow?.nextStages?.length ?? 0) > 0 || allProjects.some(
    (other) => other.id !== p.id && (other.workflow?.sharedFrom?.artworkId === p.id || other.workflow?.previousId === p.id || other.workflow?.nextStages?.some((n) => n.id === p.id))
  )) {
    return {
      ok: false,
      reason: "Linked production stage workflows cannot be deleted. Cancel the workflow instead."
    };
  }
  if (p.items.some((item) => item.versions.length > 1)) {
    return {
      ok: false,
      reason: "Workflows with submitted revisions cannot be deleted. Cancel the workflow instead."
    };
  }
  if (p.items.some(
    (item) => item.versions.some(
      (v) => v.gates.some(
        (g) => g.status === "Approved" || g.status === "Rejected"
      ) || v.correction && (v.correction.status === "Approved" || v.correction.status === "Rejected")
    )
  )) {
    return {
      ok: false,
      reason: "Workflows with recorded department decisions cannot be deleted. Cancel the workflow instead."
    };
  }
  return { ok: true };
}
function projectFileIds(p) {
  const ids = /* @__PURE__ */ new Set();
  const add = (id) => {
    if (!id) return;
    ids.add(id);
    ids.add(id + "-thumb");
  };
  add(p.workflow?.attachmentId);
  add(p.workflow?.sharedFrom?.artworkFileId);
  for (const extra of p.workflow?.additionalAttachments ?? []) {
    add(extra.id);
  }
  for (const item of p.items) {
    for (const v of item.versions) {
      add(v.file);
      for (const g of v.gates) add(g.evidence?.id);
      add(v.correction?.evidence?.id);
    }
  }
  return [...ids];
}
function displayVersion(p, local) {
  const start = Number(p.workflow?.stageVersion.match(/\d+/)?.[0]) || 1;
  return start + Math.max(0, local - 1);
}

// src/libraryData.ts
var stages = ["Artwork", "Digital Proof", "Cromalin", "Cylinder Proof"];
var types = [
  "artwork",
  "digital_proof",
  "cromalin",
  "cylinder_proof"
];
var key = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
var productId = (company, sku) => "sku:" + key(sku);
function officialCode(value) {
  return !!value.trim() && value.length <= 80 && !/[\u0000-\u001f]/.test(value) && !/^(?:pending|item[ -]?code pending|tbd|n\/?a|unknown|to be assigned|-+)$/i.test(value.trim());
}
var recordId = (r) => r.kind === "product" ? r.productId || productId(r.company, r.sku) : "supplier:" + key(r.name);
function projectStatus(p, itemIdx) {
  const v = p.items[itemIdx]?.versions.at(-1);
  const rejected = Boolean(v?.gates.some((g) => g.status === "Rejected"));
  const approved = p.signed || (!rejected && p.closed ? p.closed : void 0);
  return {
    v,
    approved,
    status: p.state || (p.signed ? "Approved" : rejected ? "Declined" : approved ? "Approved" : !v ? "Awaiting upload" : v.gates.some((g) => g.status === "Pending") ? "In review" : "Sign-off")
  };
}
function catalog(records, projects) {
  const codes = /* @__PURE__ */ new Map();
  const products = /* @__PURE__ */ new Map(), suppliers = /* @__PURE__ */ new Map();
  const artworkSubs = /* @__PURE__ */ new Map();
  function supplier(name) {
    const clean = name.trim();
    if (!clean || isInternalDesignName(clean)) return void 0;
    const id = key(clean);
    if (!suppliers.has(id))
      suppliers.set(id, {
        id,
        kind: "supplier",
        name: clean,
        contact: "",
        email: "",
        phone: "",
        products: [],
        projects: [],
        last: 0
      });
    return suppliers.get(id);
  }
  function product(data) {
    const id = data.productId || data.sku && codes.get(key(data.sku)) || recordId(data);
    if (data.sku) codes.set(key(data.sku), id);
    if (!products.has(id))
      products.set(id, { ...data, id, journeys: [], branches: [], last: 0 });
    return products.get(id);
  }
  function journey(row, name, component) {
    const clean = isInternalDesignName(name) ? "" : name.trim();
    if (clean) {
      const s = supplier(clean);
      if (s && !s.products.includes(row)) s.products.push(row);
    }
    let j = row.journeys.find((j2) => key(j2.supplier) === key(clean));
    if (!j) {
      j = { supplier: clean, component: row.packaging || component, history: [] };
      row.journeys.push(j);
    }
    return j;
  }
  for (const r of records) {
    if (r.kind === "supplier") {
      const s = supplier(r.name);
      if (s) Object.assign(s, r);
    } else {
      const cleanSup = isInternalDesignName(r.supplier) ? "" : r.supplier || "";
      const pr = product({ ...r, supplier: cleanSup });
      if (cleanSup) {
        const s = supplier(cleanSup);
        if (s && !s.products.includes(pr)) s.products.push(pr);
      }
    }
  }
  for (const p of [...projects].sort((a, b) => b.registered - a.registered)) {
    const rawName = (p.supplier || "").trim();
    const name = isInternalDesignName(rawName) ? "" : rawName;
    const s = name ? supplier(name) : void 0;
    if (s) {
      s.projects.push(p);
      s.last = Math.max(
        s.last,
        p.registered,
        ...p.items.map((i) => i.versions.at(-1)?.at || 0)
      );
    }
    if (!p.sku.trim() && !p.productId) continue;
    const w = p.workflow;
    const row = product({
      kind: "product",
      productId: p.productId,
      sku: p.sku,
      company: p.company,
      brand: p.brand,
      title: p.title,
      category: w?.productCategory || p.category,
      subcategory: w?.subcategory || "",
      pack: w?.packSize || "",
      packaging: w?.packaging || "",
      supplier: name
    });
    const itemList = p.items.length ? p.items : [{ name: w?.packaging || "Master artwork", versions: [] }];
    itemList.forEach((item, index) => {
      const { v, approved, status } = projectStatus(p, index);
      const type = v?.type.toLowerCase() || "";
      const stage2 = type.includes("cylinder") ? 3 : type.includes("cromalin") ? 2 : type.includes("digital") ? 1 : type.includes("artwork") ? 0 : w ? Math.max(0, types.indexOf(w.workflowType)) : 0;
      const number = displayVersion(p, Math.max(1, item.versions.length));
      const sub = {
        p,
        item: index,
        stage: stage2,
        number,
        approved,
        status,
        at: v?.at || p.received || p.registered
      };
      if (stage2 === 0) {
        const list = artworkSubs.get(row.id) || [];
        list.push(sub);
        artworkSubs.set(row.id, list);
      }
      if (name || stage2 > 0) {
        journey(row, name, item.name).history.push(sub);
      }
      row.last = Math.max(row.last, approved || 0);
    });
  }
  for (const row of products.values()) {
    const cleanRowSup = isInternalDesignName(row.supplier) ? "" : (row.supplier || "").trim();
    if (cleanRowSup && !row.journeys.some((j) => key(j.supplier) === key(cleanRowSup)))
      journey(row, cleanRowSup, "");
    const rawArtworks = (artworkSubs.get(row.id) || []).slice().sort((a, b) => b.at - a.at);
    const signedArtworks = rawArtworks.filter((h) => h.approved);
    for (const j of row.journeys) {
      const parents = new Set(
        j.history.flatMap((h) => [h.p.workflow?.sharedFrom?.artworkId, h.p.workflow?.previousId]).filter(Boolean)
      );
      for (const artwork of signedArtworks) {
        if (parents.has(artwork.p.id) && !j.history.includes(artwork)) j.history.push(artwork);
      }
    }
    for (const j of row.journeys) j.history.sort((a, b) => b.at - a.at);
    row.journeys.sort(
      (a, b) => (b.history[0]?.at || 0) - (a.history[0]?.at || 0)
    );
    if (rawArtworks.length > 0) {
      const allVersions = [];
      const seenSubKey = /* @__PURE__ */ new Set();
      const uniqueArtSubs = [];
      const seenProjectItem = /* @__PURE__ */ new Set();
      for (const sub of rawArtworks) {
        const dedupKey = `${sub.p.id}:${sub.item}`;
        if (seenProjectItem.has(dedupKey)) continue;
        seenProjectItem.add(dedupKey);
        uniqueArtSubs.push(sub);
      }
      for (const sub of uniqueArtSubs) {
        const it = sub.p.items[sub.item];
        const versions = it?.versions || [];
        if (!versions.length) {
          const vk = `${sub.p.id}:${sub.item}:0`;
          if (!seenSubKey.has(vk)) {
            seenSubKey.add(vk);
            allVersions.push({
              submission: sub,
              versionNumber: displayVersion(sub.p, 1),
              localIndex: 0,
              at: sub.at,
              status: sub.status,
              fileId: sub.p.workflow?.attachmentId,
              signed: sub.approved,
              gates: []
            });
          }
          continue;
        }
        versions.forEach((ver, localIndex) => {
          const vk = `${sub.p.id}:${sub.item}:${localIndex}`;
          if (seenSubKey.has(vk)) return;
          seenSubKey.add(vk);
          const verNum = displayVersion(sub.p, localIndex + 1);
          const isLatest = localIndex === versions.length - 1;
          const verApproved = ver.gates.length > 0 && ver.gates.every((g) => g.status === "Approved");
          const verDeclined = ver.gates.some((g) => g.status === "Rejected");
          const verStatus = isLatest ? sub.status : verDeclined ? "Declined" : verApproved ? "Approved" : "Closed";
          allVersions.push({
            submission: sub,
            versionNumber: verNum,
            localIndex,
            at: ver.at,
            status: verStatus,
            fileId: ver.file || sub.p.workflow?.attachmentId,
            signed: isLatest ? sub.approved : verApproved ? Math.max(...ver.gates.map((g) => g.end || ver.at)) : void 0,
            gates: ver.gates
          });
        });
      }
      allVersions.sort((a, b) => b.at - a.at || b.versionNumber - a.versionNumber);
      const primary = uniqueArtSubs.find(
        (a) => !a.p.supplier.trim() && (Boolean(a.p.workflow?.nextStages?.length) || a.p.workflow?.artworkSubtype !== "Modify")
      ) || uniqueArtSubs.find((a) => !a.p.supplier.trim()) || uniqueArtSubs[0];
      const intendedSupplier = uniqueArtSubs.map((a) => a.p.workflow?.intendedSupplier).find(Boolean);
      const latestVersion = Math.max(1, ...allVersions.map((v) => v.versionNumber));
      const latestSignedVersion = Math.max(
        0,
        ...allVersions.filter((v) => !!v.signed).map((v) => v.versionNumber)
      );
      row.master = {
        submissions: uniqueArtSubs,
        primary,
        versions: allVersions,
        latestVersion,
        latestSignedVersion,
        intendedSupplier,
        status: primary?.status || allVersions[0]?.status || "Pending"
      };
    }
    const branches = [];
    for (const j of row.journeys) {
      if (!j.supplier) continue;
      const proofSubs = j.history.filter((h) => h.stage > 0);
      const s1 = proofSubs.find((h) => h.stage === 1);
      const s2 = proofSubs.find((h) => h.stage === 2);
      const s3 = proofSubs.find((h) => h.stage === 3);
      const refSub = proofSubs.find((h) => h.p.workflow?.sharedFrom || h.p.workflow?.previousId);
      const sf = refSub?.p.workflow?.sharedFrom;
      const prevId = sf?.artworkId || refSub?.p.workflow?.previousId;
      const artMatch = (prevId ? row.master?.submissions.find((a) => a.p.id === prevId) : void 0) || j.history.find((h) => h.stage === 0) || row.master?.primary;
      const pinnedVer = sf?.artworkVersion ?? artMatch?.p.workflow?.nextStages?.find((n) => key(n.supplier) === key(j.supplier))?.artworkVersion ?? artMatch?.number;
      const pinnedFileId = sf?.artworkFileId ?? artMatch?.p.workflow?.nextStages?.find((n) => key(n.supplier) === key(j.supplier))?.artworkFileId ?? artMatch?.p.items[artMatch.item]?.versions.at(-1)?.file ?? artMatch?.p.workflow?.attachmentId;
      const sharedArtwork = artMatch && pinnedVer ? {
        projectId: artMatch.p.id,
        version: pinnedVer,
        fileId: pinnedFileId,
        sharedAt: sf?.sharedAt || refSub?.p.received || artMatch.approved,
        submission: artMatch
      } : void 0;
      const openSub = proofSubs.find((h) => !h.p.closed && !h.p.state);
      const allProofsDone = Boolean(s1?.approved) && Boolean(s2?.approved) && Boolean(s3?.approved);
      const branchStatus = openSub?.status || (allProofsDone ? "Production active" : proofSubs[0]?.status || "Allocated");
      const outdated = Boolean(
        sharedArtwork && row.master && row.master.latestSignedVersion > sharedArtwork.version
      );
      branches.push({
        supplier: j.supplier,
        component: j.component,
        stages: [s1, s2, s3],
        history: proofSubs,
        sharedArtwork,
        outdated,
        status: branchStatus
      });
    }
    row.branches = branches;
  }
  return {
    products: [...products.values()],
    suppliers: [...suppliers.values()]
  };
}
function validateRecord(input, directory) {
  const field = (k, required = true) => {
    const value = typeof input[k] === "string" ? input[k].trim().replace(/\s+/g, " ") : "";
    requireValid(!required || value, "Please enter " + k);
    requireValid(value.length <= 180, "Please shorten " + k);
    return value;
  };
  if (input.kind === "supplier") {
    const name = field("name"), email = field("email", false);
    requireValid(
      !isInternalDesignName(name),
      "Design \xB7 Nazir Abbas is an internal stage owner and cannot be registered as an external supplier."
    );
    requireValid(
      !directory.suppliers.some((s) => s.id === key(name)),
      "This supplier already exists."
    );
    requireValid(
      !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
      "Enter a valid email address."
    );
    return {
      kind: "supplier",
      name,
      email,
      phone: field("phone", false),
      contact: field("contact", false)
    };
  }
  requireValid(input.kind === "product", "Unknown registration type");
  const company = field("company"), sku = field("sku"), supplier = field("supplier", false);
  requireValid(officialCode(sku), "Enter an official item code.");
  requireValid(
    !directory.products.some((p) => key(p.sku) === key(sku)),
    "This Itemcode already exists in the Library."
  );
  requireValid(
    !supplier || !isInternalDesignName(supplier) && directory.suppliers.some((s) => s.id === key(supplier)),
    "Choose a registered supplier."
  );
  return {
    kind: "product",
    company,
    sku,
    supplier,
    title: field("title"),
    brand: field("brand"),
    category: field("category"),
    subcategory: field("subcategory"),
    variant: field("variant", false),
    pack: field("pack"),
    packaging: field("packaging", false)
  };
}
function sampleLibrary(now) {
  const records = [], projects = [];
  const names = [
    "Panda Printing",
    "EYG Printing",
    "Pearl Packaging",
    "Horizon Labels",
    "Atlas Press",
    "Orchid Flexo",
    "Crescent Print",
    "Falcon Packs",
    "Vista Graphics",
    "Palm Press",
    "Al Noor Packaging"
  ];
  names.forEach(
    (name, i) => records.push({
      kind: "supplier",
      name,
      contact: [
        "Farooq Ali",
        "Maya Noor",
        "Nadia Khan",
        "Rami Said",
        "Salma Yusuf",
        "Amir Nasser",
        "Layla Khan",
        "Hana Aziz",
        "Jamal Faris",
        "Sana Said",
        "Omar Sami"
      ][i],
      email: "proofs@" + key(name).replaceAll(" ", "") + ".example",
      phone: "+974 0000 " + String(1100 + i)
    })
  );
  const end = Math.floor(now / day) * day;
  const groups = [
    ["QFI", "Zain", "Edible Oil", "Corn Oil", "5L", "Jerry Can"],
    ["QFI", "Zain", "Edible Oil", "Sunflower Oil", "3L", "Bottle"],
    ["QFI", "Al Rai", "Edible Oil", "Palm Oil", "18L", "Tin"],
    ["QFM", "QFM", "Flour", "Pizza Flour", "50kg", "Bag"],
    ["QBake", "QBake", "Bakery", "Milk Bread", "400g", "Wrapper"],
    ["Dandy", "Dandy", "Dairy", "Fresh Milk", "1L", "Carton"],
    ["QFI", "Yara", "Edible Oil", "Palm Olein", "5L", "Jerry Can"],
    ["QFM", "Harvest", "Grains", "Oat Flakes", "500g", "Pouch"],
    ["QBake", "Daily", "Bakery", "Burger Buns", "6 pcs", "Wrapper"],
    ["Dandy", "Oasis", "Juice", "Orange Juice", "1L", "Bottle"],
    ["QFI", "Lulu", "Edible Oil", "Canola Oil", "2L", "Bottle"],
    ["QFM", "Baker", "Flour", "Cake Flour", "1kg", "Bag"],
    ["Dandy", "Meadow", "Dairy", "Yoghurt", "500g", "Tub"],
    ["QBake", "Rise", "Bakery", "Flatbread", "5 pcs", "Wrapper"]
  ];
  for (let i = 0; i < 253; i++) {
    const [company, brand, category, subcategory, pack, packaging] = groups[i % groups.length];
    const sku = "FGFCR" + String(i + 13).padStart(3, "0"), title = brand + " " + subcategory + " " + pack + " \xD7 " + (4 + Math.floor(i / groups.length)) + " \xB7 " + packaging;
    records.push({
      kind: "product",
      company,
      brand,
      category,
      subcategory,
      pack,
      packaging,
      sku,
      title,
      supplier: ""
    });
    for (let j = 0; j < (i % 3 === 0 ? 2 : 1); j++) {
      const supplier = names[(i + j) % names.length];
      const active = j === 1 && i % 2 === 0 || i % 7 === 2;
      const count2 = active ? 2 + i % 3 : 4;
      for (let k = 0; k < count2; k++) {
        if (k === 0 && j > 0) continue;
        const open = active && k === count2 - 1;
        const declined = open && i % 7 === 2;
        const at = end - (i % 90 + (count2 - 1 - k) * 5 + (j ? 1 : 2)) * day;
        const n = i === 0 ? [3, 2, 1, 1][k] : 1 + Number((i * 7 + k * 11 + j) % 41 < 2 + (i + j) % 11);
        const versions = Array.from({ length: n }, (_, v) => {
          const start = at - (n - v - 1) * day;
          const status = v < n - 1 || declined ? "Rejected" : open ? "Pending" : "Approved";
          return {
            sample: "current",
            type: stages[k],
            at: start,
            gates: [
              {
                owner: "Quality",
                start,
                due: start + 2 * day,
                status,
                ...status === "Pending" ? {} : { reviewer: "Maya Noor", end: start + hour }
              }
            ]
          };
        });
        const registered = versions[0].at;
        projects.push({
          id: "DEMO-" + (1e4 + i * 10 + j * 4 + k),
          category: "Labels",
          company,
          brand,
          title,
          sku,
          supplier: k === 0 ? "" : supplier,
          registered,
          deadline: at + 2 * day,
          urgent: false,
          closed: open ? void 0 : at + 3 * hour,
          signed: open ? void 0 : at + 2 * hour,
          items: [{ name: packaging, versions }],
          log: versions.flatMap((v, index) => {
            const gate = v.gates[0];
            const entry = {
              at: v.at,
              recorded: v.at,
              item: 0,
              version: index + 1,
              operator: "Demo Marketing",
              label: "Review requested \xB7 Quality"
            };
            return gate.end ? [
              entry,
              {
                ...entry,
                at: gate.end,
                recorded: gate.end,
                label: "Quality " + gate.status.toLowerCase() + " \xB7 Maya Noor" + (gate.status === "Rejected" ? " \u2014 Check print alignment" : "")
              }
            ] : [entry];
          })
        });
      }
    }
  }
  return { records, projects };
}

// src/productMatch.ts
var shortId = (id) => "PRD-" + id.slice(0, 8).toUpperCase();
var normal = (s) => key(s).replace(/[^\p{L}\p{N}]/gu, "");
function sameProduct(a, b) {
  return !!normal(a.title) && normal(a.title) === normal(b.title) && ["company", "brand", "pack", "variant", "packaging"].every(
    (field) => normal(a[field] || "") === normal(b[field] || "")
  );
}
function sameStageProduct(p, product, supplier, type) {
  const wfType = p.workflow?.workflowType;
  if (wfType !== type) return false;
  const sameProd = product.productId && p.productId && product.productId === p.productId || !!product.sku && !!p.sku && key(p.sku) === key(product.sku);
  if (!sameProd) return false;
  if (type === "artwork") return true;
  return key(p.supplier) === key(supplier);
}
function projectWorkflowStatus(p) {
  if (p.closed || p.state === "Cancelled") return "inactive";
  if (p.signed) return "approved";
  const items = p.items || [];
  const latestVersions = items.map((item) => item.versions?.at(-1)).filter((v) => Boolean(v));
  const allGates = latestVersions.flatMap((v) => v.gates || []);
  if (allGates.some((g) => g.status === "Rejected")) return "declined";
  if (latestVersions.length > 0 && latestVersions.every(
    (v) => (v.gates?.length || 0) > 0 && v.gates.every((g) => g.status === "Approved")
  )) {
    return "approved";
  }
  return "in_review";
}
function existingStageProjects(projects, product, supplier, type) {
  return projects.filter(
    (p) => p.state !== "Cancelled" && sameStageProduct(p, product, supplier, type)
  ).sort(
    (a, b) => (b.workflow?.historical ? b.received ?? b.registered : b.registered) - (a.workflow?.historical ? a.received ?? a.registered : a.registered)
  );
}
function inReviewMatch(projects, product, supplier, type) {
  return existingStageProjects(projects, product, supplier, type).find(
    (p) => projectWorkflowStatus(p) === "in_review"
  );
}

// server/products.ts
async function bindProduct(tx, p, c) {
  const w = p.workflow;
  if (!w || p.category !== "Labels") return;
  const products = (await tx.registrations()).filter(
    (r) => r.kind === "product"
  );
  const byCode = p.sku ? products.find((r) => key(r.sku) === key(p.sku)) : void 0;
  let product = c.productId ? products.find((r) => r.productId === c.productId) : byCode;
  if (c.productId)
    requireValid(
      product && key(product.sku) === key(p.sku),
      "Product changed. Select it again from the Library."
    );
  if (c.fields.productMode === "new")
    requireValid(
      !product,
      "Item code already registered. Select the existing product."
    );
  if (!product) {
    requireValid(
      p.sku || c.fields.productMode === "pending",
      "Select Item code pending or enter an item code."
    );
    if (p.sku)
      requireValid(
        officialCode(p.sku),
        "Enter an official item code or choose Code pending."
      );
    if (!p.sku)
      requireValid(
        p.company && p.brand && w.packSize,
        "Enter company, brand and pack size for the pending product."
      );
    const fresh = {
      kind: "product",
      productId: crypto.randomUUID(),
      sku: p.sku,
      title: p.title,
      company: p.company,
      brand: p.brand,
      status: "Active",
      supplier: "",
      pack: w.packSize || "",
      variant: c.fields.variant?.trim().slice(0, 100) || "",
      category: w.productCategory || "",
      subcategory: w.subcategory || "",
      packaging: w.packaging || ""
    };
    const duplicate = products.find((r) => sameProduct(fresh, r));
    requireValid(
      !duplicate,
      "Matching product already exists. Select it in the Library or distinguish the variant and packaging."
    );
    await tx.register(fresh);
    product = fresh;
  }
  p.productId = product.productId;
  p.sku = product.sku;
  const allProjects = await tx.listProjects();
  const isNewArt = w.workflowType === "artwork" && w.artworkSubtype !== "Modify";
  const isNewProof = w.workflowType === "digital_proof" && w.proofSubtype !== "Revision";
  const stageHistory = existingStageProjects(
    allProjects,
    product,
    p.supplier,
    w.workflowType
  );
  const inReview = inReviewMatch(
    allProjects,
    product,
    p.supplier,
    w.workflowType
  );
  if (inReview) {
    const ref = inReview.workflow?.referenceCode || inReview.title;
    requireValid(
      false,
      `Workflow ${ref} is still In Review for this product. Wait for approval, or close or cancel it before launching another.`
    );
  }
  if (isNewArt && stageHistory.length > 0) {
    requireValid(
      false,
      "Master Artwork already exists for this SKU. Switch to Modify Artwork instead."
    );
  }
  if (isNewProof && p.supplier.trim() && stageHistory.length > 0) {
    requireValid(
      false,
      "Digital Proof already exists for this SKU and supplier. Switch to Revision Digital Proof instead."
    );
  }
  if (!p.sku)
    p.log.push({
      label: "Item code pending \xB7 " + shortId(product.productId),
      at: p.registered,
      recorded: Date.now(),
      operator: w.initiator || "Marketing"
    });
}
async function assignProduct(tx, id, raw, operator) {
  const sku = typeof raw === "string" ? raw.trim() : "";
  requireValid(officialCode(sku), "Enter a valid official item code.");
  const products = (await tx.registrations()).filter(
    (r) => r.kind === "product"
  );
  const product = products.find((r) => r.productId === id);
  requireValid(
    id && product && !product.sku,
    "Unknown product or code already assigned."
  );
  requireValid(
    !products.some((r) => key(r.sku) === key(sku)),
    "Item code already registered to another product."
  );
  await tx.assignCode(id, sku);
  const at = Date.now();
  const linked = (await tx.listProjects()).filter((p) => p.productId === id);
  for (const p of linked) {
    p.sku = sku;
    p.log.push({
      label: "Item code assigned \xB7 " + sku,
      at,
      recorded: at,
      operator
    });
    await tx.saveProject(p);
  }
  return { sku, updated: linked.length };
}

// src/progression.ts
function nextProof(p) {
  const w = p.workflow;
  if (!w || !p.signed || p.state || p.category !== "Labels" || !p.sku && !p.productId)
    return;
  const index = types.indexOf(w.workflowType) + 1;
  if (index < 1 || index >= types.length) return;
  return { type: types[index], label: stages[index] };
}
function artworkSource(parent, version, sharedAt) {
  const w = parent.workflow;
  requireValid(
    w?.workflowType === "artwork" && parent.signed && !parent.state,
    "Select a signed master artwork."
  );
  const proofs = parent.items[0]?.versions ?? [];
  const index = version - displayVersion(parent, 1);
  const proof = proofs[index];
  requireValid(
    Number.isSafeInteger(version) && version > 0 && proof && (index === proofs.length - 1 || proof.gates.length && proof.gates.every((g) => g.status === "Approved")),
    "Choose an approved version of this master artwork."
  );
  const approvedAt = index === proofs.length - 1 ? parent.signed : Math.max(proof.at, ...proof.gates.map((g) => g.end ?? proof.at));
  requireValid(
    sharedAt >= approvedAt,
    "Proof receipt must follow artwork approval."
  );
  return {
    artworkId: parent.id,
    artworkVersion: version,
    artworkFileId: proof.file || (index === 0 ? w.attachmentId : void 0),
    sharedAt
  };
}
function linkSource(child, parent, rawVersion) {
  const w = child.workflow;
  requireValid(
    w && w.previousId === parent.id && parent.workflow && child.productId && child.productId === parent.productId,
    "Select a source workflow for the same product."
  );
  if (w.workflowType !== "digital_proof") return;
  if (parent.workflow.workflowType === "digital_proof") {
    requireValid(
      key(child.supplier) === key(parent.supplier),
      "Select a proof for this supplier."
    );
    w.sharedFrom = parent.workflow.sharedFrom;
  } else {
    const version = rawVersion === void 0 ? displayVersion(parent, parent.items[0]?.versions.length || 1) : Number(rawVersion);
    const sharedAt = child.received ?? child.registered;
    const source = artworkSource(parent, version, sharedAt);
    requireValid(
      child.supplier && !isInternalDesignName(child.supplier),
      "Choose a printing supplier."
    );
    const links = parent.workflow.nextStages ?? [];
    requireValid(
      !links.some(
        (s) => key(s.supplier) === key(child.supplier) && (s.artworkVersion ?? version) >= version
      ),
      "This supplier already has this artwork. Start a proof revision instead."
    );
    w.sharedFrom = source;
    parent.workflow.nextStages = [
      ...links,
      {
        id: child.id,
        supplier: child.supplier,
        type: w.workflowType,
        artworkVersion: version,
        artworkFileId: source.artworkFileId,
        sharedAt
      }
    ];
    parent.log.push({
      at: sharedAt,
      recorded: Date.now(),
      operator: child.log.at(-1)?.operator ?? "Marketing",
      label: "Digital proof started \xB7 " + child.supplier + " (Artwork v." + version + ")"
    });
  }
  if (w.sharedFrom) {
    for (const item of child.items)
      for (const proof of item.versions)
        proof.artworkVersion = w.sharedFrom.artworkVersion;
  }
  return parent.workflow.workflowType === "artwork" ? parent : void 0;
}
function advance(previous, c, operator, now = Date.now()) {
  const next = nextProof(previous);
  requireValid(
    next && previous.workflow && previous.signed && c.kind === "create" && c.id === previous.id,
    "Sign off the previous stage first."
  );
  requireValid(
    c.revision === previous.log.length,
    "Project changed. Refresh before continuing."
  );
  const w = previous.workflow;
  const supplier = (w.workflowType === "artwork" ? c.fields.supplier : previous.supplier || c.fields.supplier)?.trim();
  requireValid(supplier && supplier.length <= 200, "Enter a supplier.");
  requireValid(
    !isInternalDesignName(supplier),
    "Choose a printing supplier rather than internal Design."
  );
  const maxVersion = Math.max(
    ...previous.items.map((i) => displayVersion(previous, i.versions.length))
  );
  const requestedArtVer = c.meta?.sharedFrom?.artworkVersion ?? (c.fields.artworkVersion ? Number(c.fields.artworkVersion) : void 0);
  const artworkVersion = requestedArtVer ?? maxVersion;
  if (c.meta?.sharedFrom)
    requireValid(
      c.meta.sharedFrom.artworkId === previous.id,
      "Incorrect artwork source."
    );
  const existingForSupplier = (w.nextStages || []).filter(
    (s) => key(s.supplier) === key(supplier)
  );
  if (w.workflowType === "artwork") {
    const alreadySameOrNewer = existingForSupplier.some(
      (s) => (s.artworkVersion ?? maxVersion) >= artworkVersion
    );
    requireValid(
      !alreadySameOrNewer,
      "This supplier already has a linked proof for artwork v." + artworkVersion + "."
    );
  } else {
    requireValid(
      existingForSupplier.length === 0,
      "This supplier already has a linked proof."
    );
  }
  requireValid(
    c.file || c.meta?.attachmentLink || c.meta?.subStatus === "awaiting_supplier_upload",
    "Attach the new proof or provide an HTTPS link."
  );
  const parent = previous.closed ? structuredClone(previous) : apply(
    previous,
    {
      kind: "close",
      revision: c.revision,
      fields: { communicated: c.fields.communicated }
    },
    operator,
    now
  );
  const sharedFrom = w.workflowType === "artwork" ? artworkSource(previous, artworkVersion, now) : w.sharedFrom;
  const artworkFileId = sharedFrom?.artworkFileId;
  const child = apply(
    void 0,
    {
      kind: "create",
      file: c.file,
      thumb: c.thumb,
      owners: c.owners,
      fields: {
        title: previous.title,
        category: previous.category,
        brand: previous.brand,
        company: previous.company,
        sku: previous.sku,
        supplier,
        packaging: w.packaging || "",
        subcategory: w.subcategory || "",
        deliverables: previous.items.map((i) => i.name).join(","),
        received: c.fields.received,
        review: c.fields.review,
        deadline: c.fields.deadline
      },
      meta: {
        workflowType: next.type,
        subStatus: c.meta?.subStatus,
        historical: c.meta?.historical === true,
        stageVersion: c.meta?.stageVersion || (w.workflowType === "artwork" ? "v." + artworkVersion : "v." + maxVersion),
        sharedFrom,
        productCategory: w.productCategory,
        packSize: w.packSize,
        artworkChannel: w.artworkChannel,
        priority: w.priority,
        proofSubtype: w.workflowType === "artwork" && existingForSupplier.length > 0 ? "Revision" : "New",
        attachmentFileName: c.meta?.attachmentFileName,
        attachmentLink: c.meta?.attachmentLink
      }
    },
    operator,
    now
  );
  requireValid(
    child.received && child.received >= (parent.communicated ?? previous.signed),
    "Proof receipt must follow sign-off and communication to Procurement."
  );
  child.productId = previous.productId;
  child.workflow.previousId = previous.id;
  if (child.workflow?.sharedFrom && w.workflowType === "artwork") {
    child.workflow.sharedFrom.sharedAt = child.received;
  }
  parent.workflow.nextStages = [
    ...w.nextStages || [],
    {
      id: child.id,
      supplier,
      type: next.type,
      ...w.workflowType === "artwork" ? { artworkVersion, artworkFileId, sharedAt: child.received } : {}
    }
  ];
  parent.log.push({
    at: child.received,
    recorded: now,
    operator,
    label: next.label + " started \xB7 " + supplier + (w.workflowType === "artwork" ? ` (Artwork v.${artworkVersion})` : "")
  });
  child.log.push({
    at: child.received,
    recorded: now,
    operator,
    label: "Continued from " + w.referenceCode + (w.workflowType === "artwork" ? ` \xB7 Artwork v.${artworkVersion}` : "")
  });
  return { parent, child };
}

// server/deepseek.ts
function deepseekModel() {
  return process.env.DEEPSEEK_BRIEF_MODEL?.trim() || "deepseek-chat";
}
function deepseekOptions(model) {
  return {
    model,
    ...model.startsWith("deepseek-v4") ? { thinking: { type: "disabled" } } : {},
    response_format: { type: "json_object" }
  };
}

// src/metrics.ts
var dateInput = (ms) => new Date(ms + 3 * hour).toISOString().slice(0, 19);
var shortDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Qatar",
  month: "short",
  day: "numeric"
});
var fullDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Qatar",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit"
});
var fullDateUS = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Qatar",
  month: "2-digit",
  day: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false
});
var shortDateUS = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Qatar",
  month: "2-digit",
  day: "2-digit"
});
var qatarParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Qatar",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false
});
function urgency(a, now) {
  const remaining = a.gate.due - now;
  return remaining < 0 ? "Overdue" : remaining <= 24 * hour ? "Due soon" : "Within deadline";
}
function categoryScope(projects, category) {
  const unique = [...new Map(projects.map((p) => [p.id, p])).values()];
  const filtered = unique.filter((p) => !category || p.category === category);
  const active = filtered.filter((p) => !p.closed && !p.state);
  const all = active.flatMap(actions);
  return { filtered, active, all };
}

// src/briefData.ts
function briefFacts(projects, now) {
  const { active, all } = categoryScope(projects);
  const late = all.filter((a) => urgency(a, now) === "Overdue");
  const queues = departments.map((owner) => {
    const tasks = all.filter((a) => a.gate.owner === owner);
    return {
      owner,
      pending: tasks.length,
      overdue: tasks.filter((a) => a.gate.due < now).length,
      dueSoon: tasks.filter((a) => urgency(a, now) === "Due soon").length
    };
  }).filter((q) => q.pending);
  return {
    date: dateInput(now).slice(0, 10),
    projects: active.length,
    pending: all.length,
    overdue: late.length,
    dueSoon: all.filter((a) => urgency(a, now) === "Due soon").length,
    oldestLateDays: late.reduce(
      (n, a) => Math.max(n, Math.floor((now - a.gate.due) / day)),
      0
    ),
    signoff: active.filter((p) => stage(p) === "Sign-off" && !p.signed).length,
    rework: active.filter((p) => stage(p) === "Rework").length,
    health: all.length ? Math.floor(100 * (all.length - late.length) / all.length) : null,
    queues
  };
}
function count(n, noun) {
  return n + " " + noun + (n === 1 ? "" : "s");
}
function priorities(f) {
  const options = [];
  for (const q of f.queues.filter((q2) => q2.overdue).sort((a, b) => b.overdue - a.overdue)) {
    options.push({
      fact: q.owner + " has " + count(q.overdue, "overdue action") + ".",
      next: "Ask for a recovery date for the oldest item."
    });
  }
  if (f.rework)
    options.push({
      fact: count(f.rework, "project") + (f.rework === 1 ? " needs" : " need") + " rework.",
      next: "Check who owns the revisions."
    });
  if (f.dueSoon)
    options.push({
      fact: count(f.dueSoon, "action") + (f.dueSoon === 1 ? " is" : " are") + " due in the next 24 hours.",
      next: "Confirm reviewers can meet the deadlines."
    });
  if (f.signoff)
    options.push({
      fact: count(f.signoff, "project") + (f.signoff === 1 ? " awaits" : " await") + " sign-off.",
      next: "Confirm the final review schedule."
    });
  if (!options.length && f.pending)
    options.push({
      fact: "No actions are due in the next 24 hours.",
      next: "Review upcoming handoffs."
    });
  return options;
}

// server/dailyBrief.ts
async function analyze(facts, key2, model, send) {
  const choices = priorities(facts).map(({ fact }, focus) => ({ focus, fact }));
  try {
    const res = await send("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key2,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        ...deepseekOptions(model),
        temperature: 0.2,
        max_tokens: 200,
        messages: [
          {
            role: "system",
            content: "You advise an executive overseeing packaging artwork approvals. Analyze the supplied portfolio totals and queues. dueSoon means the next 24 hours. Pick the highest-impact focus from choices, considering overdue concentration, age and rework. Return JSON only with focus (the supplied integer index) and question (one concise follow-up question in English for the executive to ask Marketing about that focus). Ask about a recovery time, blocker or handoff. Use 90 characters or fewer. No numbers, names, unsupported assumptions, links or formatting. Do not repeat the selected fact."
          },
          { role: "user", content: JSON.stringify({ facts, choices }) }
        ]
      }),
      signal: AbortSignal.timeout(8e3)
    });
    if (!res.ok) return null;
    const result = await res.json();
    const { focus, question } = JSON.parse(result.choices[0].message.content);
    if (!Number.isInteger(focus) || !choices[focus] || typeof question !== "string" || !/^[A-Za-z][A-Za-z ,’'\-]{8,88}\?$/.test(question.trim()))
      return null;
    return { focus, question: question.trim() };
  } catch {
    return null;
  }
}
function createDailyBrief(send = fetch) {
  let cache;
  return async (projects, now) => {
    const facts = briefFacts(projects, now);
    const key2 = process.env.DEEPSEEK_API_KEY?.trim();
    const model = deepseekModel();
    if (!key2 || !facts.pending) return { facts, advice: null };
    const id = JSON.stringify([model, facts]);
    if (!cache || cache.id !== id || cache.until <= now) {
      const entry = {
        id,
        until: now + 864e5,
        advice: analyze(facts, key2, model, send)
      };
      cache = entry;
      entry.advice.then((advice) => {
        if (!advice) entry.until = now + 3e5;
      });
    }
    return { facts, advice: await cache.advice };
  };
}

// server/startup.ts
var messages = {
  AUTH_CONFIG: "Set a private four-digit MARKETING_PIN in Vercel Production and redeploy.",
  SESSION_CONFIG: "Set SESSION_SECRET to at least 32 random characters in Vercel Production and redeploy.",
  DB_URL: "Check ARTFLOW_DATABASE_URL. Use the full PostgreSQL pooler URI with a URL-encoded password.",
  DB_LOGIN: "Database login failed. Check the pooler username and encoded database password.",
  DB_NETWORK: "Cannot reach PostgreSQL. Check the Supabase pooler host, port and project status.",
  DB_TLS: "Database certificate verification failed. Check the pooler host and ARTFLOW_DATABASE_CA.",
  DB_CA_CONFIG: "Set ARTFLOW_DATABASE_CA to the complete public Supabase CA certificate in PEM format.",
  DB_TLS_HOST: "The certificate does not match the database hostname. Copy the exact hostname from Supabase Connect.",
  DB_TLS_DATE: "The database certificate is expired or not yet valid. Check the current certificate in Supabase.",
  DB_PHASE1: "Run the Phase 1 product ID migration in Supabase before using this release.",
  DB_SCHEMA: "The ARTFLOW schema was not found. Check that the URI points to the imported project.",
  DB_ACCESS: "The database role needs access to the ARTFLOW schema and tables.",
  DB_BUSY: "Database connection limit reached. Check pooler capacity and retry.",
  SERVER: "Server unavailable. Check the Vercel function logs."
};
function startupError(code) {
  return Object.assign(new Error(messages[code]), { code });
}
function safeFailure(err) {
  const value = err;
  const code = String(value?.code ?? "");
  const message = String(value?.message ?? "");
  function classify() {
    if (Object.hasOwn(messages, code)) return code;
    if (["28P01", "28000"].includes(code) || /tenant or user not found|password authentication failed/i.test(message))
      return "DB_LOGIN";
    if (["3F000", "42P01", "3D000"].includes(code)) return "DB_SCHEMA";
    if (code === "42501") return "DB_ACCESS";
    if (code === "53300" || /max clients reached/i.test(message))
      return "DB_BUSY";
    if (code === "ERR_TLS_CERT_ALTNAME_INVALID") return "DB_TLS_HOST";
    if (["CERT_HAS_EXPIRED", "CERT_NOT_YET_VALID"].includes(code))
      return "DB_TLS_DATE";
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/.test(code))
      return "DB_TLS";
    if ([
      "ENOTFOUND",
      "EAI_AGAIN",
      "ENETUNREACH",
      "EHOSTUNREACH",
      "ECONNREFUSED",
      "ECONNRESET",
      "ETIMEDOUT"
    ].includes(code) || /connection timeout|timeout expired|connection terminated/i.test(message))
      return "DB_NETWORK";
    return "SERVER";
  }
  const reason = classify();
  return { code: reason, error: "[" + reason + "] " + messages[reason] };
}
function databaseUri(input) {
  try {
    const url = new URL(input);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || url.hash)
      throw startupError("DB_URL");
    if (url.hostname.endsWith(".supabase.com") || url.hostname.endsWith(".supabase.co")) {
      if (!url.username || !url.password || /^\[?(?:YOUR[-_ ]?PASSWORD|PASSWORD)\]?$/i.test(
        decodeURIComponent(url.password)
      ))
        throw startupError("DB_URL");
      url.searchParams.set("sslmode", "verify-full");
      return url.toString();
    }
    return input;
  } catch {
    throw startupError("DB_URL");
  }
}

// server/postgres.ts
import { X509Certificate } from "node:crypto";
import tls from "node:tls";
import { Pool } from "pg";
function connectionOptions(input, ca = process.env.ARTFLOW_DATABASE_CA) {
  const connectionString = databaseUri(input);
  if (!ca?.trim()) return { connectionString };
  const url = new URL(connectionString);
  const pem = ca.trim().replace(/(?:\\r)?\\n/g, "\n");
  const blocks = pem.match(
    /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g
  );
  if (!blocks || blocks.join("").replace(/\s/g, "") !== pem.replace(/\s/g, ""))
    throw startupError("DB_CA_CONFIG");
  try {
    for (const block of blocks) {
      if (!new X509Certificate(block).ca) throw startupError("DB_CA_CONFIG");
    }
  } catch {
    throw startupError("DB_CA_CONFIG");
  }
  for (const param of [
    "ssl",
    "sslmode",
    "sslcert",
    "sslkey",
    "sslrootcert",
    "uselibpqcompat"
  ])
    url.searchParams.delete(param);
  const roots = tls.getCACertificates?.("default") ?? tls.rootCertificates;
  return {
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true, ca: [...roots, ...blocks] }
  };
}
function database(url) {
  const pool = new Pool({
    ...connectionOptions(url),
    max: 3,
    connectionTimeoutMillis: 1e4,
    allowExitOnIdle: true
  });
  pool.on("error", () => console.error("ARTFLOW database connection lost"));
  const query = async (sql, args) => (await pool.query(sql, args)).rows;
  async function transaction(fn) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const result = await fn(
        async (sql, args) => (await client.query(sql, args)).rows
      );
      await client.query("commit");
      return result;
    } catch (err) {
      await client.query("rollback");
      throw err;
    } finally {
      client.release();
    }
  }
  return { query, transaction, close: () => pool.end() };
}
function pgRecords(q) {
  async function register(r, existing = false) {
    if (r.kind === "supplier") {
      const id = r.supplierId || "SUP-" + crypto.randomUUID();
      await q(
        "insert into artflow.suppliers(name_key,supplier_id,body) values($1,$2,$3)" + (existing ? " on conflict(name_key) do nothing" : ""),
        [key(r.name), id, JSON.stringify({ ...r, supplierId: id })]
      );
    } else {
      const [row] = await q(
        "insert into artflow.products(product_id,code,body) values($1,$2,$3)" + (existing ? " on conflict(code) do nothing" : "") + " returning product_id",
        [
          r.productId || crypto.randomUUID(),
          key(r.sku) || null,
          JSON.stringify(r)
        ]
      );
      const id = row?.product_id ?? (await q("select product_id from artflow.products where code=$1", [
        key(r.sku)
      ]))[0].product_id;
      if (r.supplier) await allocate(id, r.supplier);
      return id;
    }
  }
  async function allocate(id, name) {
    await q(
      "insert into artflow.allocations(product_id,name_key) values($1,$2) on conflict do nothing",
      [id, key(name)]
    );
  }
  const readProjects = "select body || jsonb_strip_nulls(jsonb_build_object('productId',product_id)) as body from artflow.projects";
  return {
    register,
    async assignCode(id, sku) {
      const rows = await q(
        "update artflow.products set code=$2, body=jsonb_set(body,'{sku}',to_jsonb($3::text)), synced_at=null where product_id=$1 and code is null returning product_id",
        [id, key(sku), sku]
      );
      if (!rows.length)
        throw Error("Product already assigned or missing. Refresh the Library.");
    },
    async drafts() {
      return q(
        "select id,title,updated_at from artflow.workflow_drafts order by updated_at desc"
      );
    },
    async draft(id) {
      return (await q("select body from artflow.workflow_drafts where id=$1", [id]))[0]?.body;
    },
    async saveDraft(id, title, body) {
      await q(
        "insert into artflow.workflow_drafts(id,title,body) values($1,$2,$3)",
        [id, title, JSON.stringify(body)]
      );
    },
    async removeDraft(id) {
      await q("delete from artflow.workflow_drafts where id=$1", [id]);
    },
    registrations: async () => (await q(
      "select body || jsonb_build_object('productId',product_id) as body from artflow.products union all select body from artflow.suppliers"
    )).map((r) => r.body),
    listProjects: async () => (await q(readProjects + " order by updated_at desc")).map(
      (r) => r.body
    ),
    getProject: async (id) => (await q(readProjects + " where id=$1 for update", [id]))[0]?.body,
    async saveProject(p) {
      const w = p.workflow;
      const externalSupplier = p.supplier && !isInternalDesignName(p.supplier) ? p.supplier.trim() : "";
      if (externalSupplier)
        await register(
          {
            kind: "supplier",
            name: externalSupplier,
            contact: "",
            email: "",
            phone: ""
          },
          true
        );
      if (p.productId) {
        if (externalSupplier) await allocate(p.productId, externalSupplier);
      } else if (p.sku)
        p.productId = await register(
          {
            kind: "product",
            sku: p.sku,
            title: p.title,
            company: p.company,
            brand: p.brand,
            category: w?.productCategory || "",
            subcategory: w?.subcategory || "",
            pack: w?.packSize || "",
            packaging: w?.packaging || "",
            supplier: externalSupplier
          },
          true
        );
      await q(
        "insert into artflow.projects(id,product_id,name_key,body) values($1,$2,$3,$4) on conflict(id) do update set body=excluded.body,updated_at=now()",
        [p.id, p.productId || null, externalSupplier ? key(externalSupplier) : null, JSON.stringify(p)]
      );
      if (w?.sharedFrom?.artworkId && externalSupplier) {
        await q(
          `insert into artflow.artwork_shares(
            id, product_id, artwork_project_id, artwork_version, supplier_key, proof_project_id, artwork_file_id, shared_at
          ) values($1,$2,$3,$4,$5,$6,$7,$8)
          on conflict(proof_project_id) do update set
            product_id=excluded.product_id,
            supplier_key=excluded.supplier_key,
            artwork_project_id=excluded.artwork_project_id,
            artwork_version=excluded.artwork_version,
            artwork_file_id=excluded.artwork_file_id,
            shared_at=excluded.shared_at`,
          [
            `${p.id}:v${w.sharedFrom.artworkVersion}`,
            p.productId || null,
            w.sharedFrom.artworkId,
            w.sharedFrom.artworkVersion,
            key(externalSupplier),
            p.id,
            w.sharedFrom.artworkFileId || null,
            w.sharedFrom.sharedAt || p.received || p.registered
          ]
        );
      }
    },
    async deleteProject(id) {
      await q("delete from artflow.history where project_id=$1", [id]);
      await q("delete from artflow.projects where id=$1", [id]);
    },
    async saveFile(id, mime, content) {
      await q("insert into artflow.files values($1,$2,$3)", [id, mime, content]);
    },
    async deleteFile(id) {
      await q("delete from artflow.files where id=$1", [id]);
    },
    async getFile(id) {
      const row = (await q("select mime,content from artflow.files where id=$1", [id]))[0];
      return row ? { mime: String(row.mime), content: Buffer.from(row.content) } : void 0;
    },
    async getAccountPrefs(id) {
      const r = (await q("select * from artflow.preferences where id=$1", [id]))[0];
      return r ? {
        preferences: r.preferences,
        updatedAt: Number(r.updated_at)
      } : void 0;
    },
    async saveAccountPrefs(id, preferences) {
      const updatedAt = Date.now();
      await q(
        "insert into artflow.preferences values($1,$2,$3) on conflict(id) do update set preferences=excluded.preferences,updated_at=excluded.updated_at",
        [id, JSON.stringify(preferences), updatedAt]
      );
      return { preferences, updatedAt };
    }
  };
}
async function postgresStore(url) {
  const db = database(url);
  try {
    await db.query("select product_id from artflow.products limit 0");
  } catch (err) {
    await db.close();
    if (err.code === "42703")
      throw startupError("DB_PHASE1");
    throw err;
  }
  return {
    ...pgRecords(db.query),
    kind: "postgres",
    transaction: (fn) => db.transaction(async (q) => {
      await q("select pg_advisory_xact_lock(49071182)");
      return fn(pgRecords(q));
    })
  };
}

// server/app.ts
import express from "express";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual
} from "node:crypto";

// server/examples.ts
function examples(now) {
  const names = [
    ["Labels", "Sunflower Oil 1.8 L", "Front label", []],
    ["Branding", "Delivery fleet refresh", "Vehicle wrap", ["Design"]],
    [
      "Labels",
      "Corn Oil 750 ml",
      "Bottle sleeve",
      ["Quality", "Arabic", "Production"]
    ],
    ["POSM", "Retail display stand", "Header panel", ["Supplier"]],
    ["Labels", "Canola Oil 5 L", "Carton", ["Marketing"]],
    ["Branding", "Corporate stationery", "Letterhead", []],
    ["Labels", "Blended Oil 3 L", "Back label", ["Supplier"]],
    ["POSM", "Aisle end display", "Shelf strip", ["Design", "Production"]],
    ["Misc", "Product specification sheet", "Insert", ["Arabic", "Quality"]],
    [
      "Branding",
      "Warehouse signage",
      "Exterior graphics",
      ["Design", "Production"]
    ],
    ["Labels", "Olive Oil 500 ml", "Label", ["Quality", "Arabic"]],
    ["POSM", "Seasonal campaign", "Wobbler", ["Marketing"]],
    [
      "Labels",
      "Vegetable Oil 2 L",
      "Sleeve",
      ["Arabic", "Production", "Quality"]
    ],
    ["Misc", "Trade show invitation", "Invitation", ["Design"]],
    ["Branding", "Brand manual", "Guidelines", ["Marketing"]],
    ["Labels", "Frying Oil 10 L", "Tin", ["Quality", "Design"]],
    ["POSM", "In-store banners", "Banner", ["Supplier"]],
    ["Labels", "Sunflower Oil 900 ml", "Bottle", ["Quality", "Production"]],
    ["Labels", "Corn Oil 1.8 L", "Carton", ["Quality", "Arabic"]],
    ["Branding", "Building wayfinding", "Signage", ["Design", "Arabic"]],
    ["Labels", "Oil assortment", "Case", ["Marketing"]],
    ["POSM", "Checkout display", "Counter unit", ["Production", "Design"]],
    ["Labels", "Olive Oil 1 L", "Label", ["Quality", "Arabic"]],
    ["Misc", "Dealer invitation", "Card", ["Marketing"]]
  ];
  return Array.from({ length: names.length + 124 }, (_, i) => {
    const [category, title, name, owners] = names[i % names.length];
    const closed = i < names.length ? void 0 : now - ((i - names.length) * 0.5 + 0.05) * day;
    const registered = closed ? closed - (2.6 + Math.sin(i / 2) * 1.2 + Math.cos(i / 4) * 0.9 + (i > 84 ? 1 : 0)) * day : now - (i % 9 + 2) * day;
    const start = closed ? registered + hour : now - (i % 7 + 1) * 5 * hour;
    const due = start + 24 * hour;
    const operator = "Demo Marketing";
    const slot = i % names.length;
    const group = [
      0,
      1,
      0,
      2,
      0,
      3,
      1,
      4,
      5,
      1,
      0,
      3,
      1,
      2,
      0,
      0,
      1,
      1,
      0,
      4,
      0,
      2,
      1,
      5
    ][slot];
    const workflowType = [
      "artwork",
      "digital_proof",
      "digital_proof",
      "artwork",
      "cromalin",
      "cylinder_proof",
      "artwork"
    ][i % 7];
    const p = {
      id: "DEMO-" + (100 + i),
      category,
      title,
      company: ["QFI", "QFI", "QFM", "QBake", "Dandy", "QFM"][group],
      brand: ["Al Rai", "Zain", "QFM", "QBake", "Dandy", "Daily"][group],
      sku: "EX-" + slot,
      supplier: [
        "Gulf Print",
        "PackArt",
        "Doha Packaging",
        "Qatar Labels",
        "Flexo Tech"
      ][i % 5],
      workflow: {
        workflowType,
        artworkSubtype: workflowType === "artwork" ? i % 2 ? "Modify" : "New" : void 0,
        priority: i % 6 === 2 ? "Urgent" : "Normal",
        stageVersion: "v.1",
        artworkChannel: category,
        packSize: title.match(/[\d.]+ (?:L|ml)/)?.[0],
        productCategory: category === "Labels" ? "Edible oils" : category,
        subStatus: owners.length || closed ? "in_parallel_review" : "awaiting_design_upload",
        selectedReviewDepts: owners,
        referenceCode: "EXAMPLE-" + i
      },
      urgent: i % 6 === 2,
      registered,
      received: registered - 6 * hour,
      deadline: registered + 10 * day,
      closed,
      items: [{ name, versions: [] }],
      log: [
        {
          at: registered,
          recorded: registered,
          label: "Project registered",
          operator
        }
      ]
    };
    if (owners.length || closed) {
      const rejected = !closed && owners.includes("Supplier");
      const gates = departments.slice(0, 4).map((owner) => {
        const pending = !closed && owners.includes(owner);
        return {
          owner,
          status: pending ? "Pending" : rejected && owner === "Quality" ? "Rejected" : "Approved",
          start,
          due,
          end: pending ? void 0 : start + hour,
          reviewer: pending ? void 0 : "Demo reviewer",
          operator: pending ? void 0 : operator
        };
      });
      p.items[0].versions.push({
        sample: "current",
        type: {
          digital_proof: "Digital proof",
          artwork: "Artwork",
          cromalin: "Cromalin",
          cylinder_proof: "Cylinder proof"
        }[workflowType],
        at: start,
        gates,
        correction: rejected ? {
          owner: "Supplier",
          status: "Pending",
          start: start + 2 * hour,
          due
        } : void 0
      });
      p.log.push({
        at: start,
        recorded: start,
        label: "Review requested",
        operator
      });
      for (const g of gates)
        if (g.end)
          p.log.push({
            label: g.owner + " " + g.status.toLowerCase(),
            at: g.end,
            recorded: g.end,
            operator
          });
      if (rejected)
        p.log.push({
          label: "Correction requested \xB7 Supplier",
          at: start + 2 * hour,
          recorded: start + 2 * hour,
          operator
        });
    }
    if (closed) {
      if (i % 5 === 2 || i % 11 === 0) {
        const owner = departments[i % 4];
        const sent = registered + 0.5 * hour;
        const revised = registered + Math.min((closed - registered) / 2, (4 + i % 18) * hour);
        const proof = p.items[0].versions[0];
        for (const g of proof.gates) {
          g.start = revised;
          g.end = revised + hour;
          g.due = revised + day;
        }
        proof.at = revised;
        p.log = p.log.slice(0, 1);
        p.items[0].versions.unshift({
          type: proof.type,
          at: registered,
          gates: [
            {
              owner,
              start: registered,
              due: registered + day,
              end: sent,
              status: "Rejected"
            }
          ],
          correction: {
            owner: "Supplier",
            start: sent,
            due: sent + 12 * hour,
            end: revised,
            status: "Approved"
          }
        });
        p.log.push(
          {
            at: sent,
            recorded: sent,
            operator,
            label: owner + " rejected \xB7 Demo reviewer \u2014 Check layout"
          },
          {
            at: revised,
            recorded: revised,
            operator,
            label: "Revision uploaded"
          }
        );
        for (const gate of proof.gates)
          p.log.push({
            at: gate.end,
            recorded: gate.end,
            operator,
            label: gate.owner + " approved"
          });
      }
      p.signed = closed - hour;
      p.communicated = closed - hour / 2;
      p.log.push({
        at: closed,
        recorded: closed,
        label: "Ticket closed",
        operator
      });
    }
    return p;
  });
}

// src/account.ts
var APP_VERSION = "2.4.0";
var THEME_OPTIONS = ["Light", "Dark", "System"];
var DATE_FORMATS = ["DD MMM YYYY", "MM/DD/YYYY", "YYYY-MM-DD"];
var DENSITY_OPTIONS = ["comfortable", "compact"];
var LANDING_PAGES = [
  { path: "/", label: "Home" },
  { path: "/activity", label: "Activity" },
  { path: "/analytics", label: "Analytics" },
  { path: "/library", label: "Products" },
  { path: "/suppliers", label: "Suppliers" }
];
var PRIVILEGED_KEYS = [
  "id",
  "role",
  "permissions",
  "isAdmin",
  "email",
  "designation",
  "company",
  "demo",
  "authProvider"
];
var MAX_AVATAR_BYTES = 25e4;
function defaultPreferencesFor(identity) {
  return {
    displayName: identity.name,
    avatar: null,
    theme: "Dark",
    reducedMotion: false,
    notifications: {
      approvals: true,
      overdueTasks: true,
      rejections: true,
      emailAlerts: false
    },
    workspace: {
      landingPage: "/",
      dateFormat: "DD MMM YYYY",
      density: "comfortable"
    }
  };
}
function isValidAvatarDataUrl(value) {
  if (typeof value !== "string") return false;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([\w+/=]+)$/.exec(value);
  if (!m) return false;
  const approxBytes = Math.floor(m[2].length * 3 / 4);
  return approxBytes > 0 && approxBytes <= MAX_AVATAR_BYTES;
}
function hasPrivilegedKey(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  for (const key2 of PRIVILEGED_KEYS) {
    if (key2 in raw) return key2;
  }
  return null;
}
function validateAndMergePreferences(raw, current2) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Invalid preferences payload" };
  }
  const obj = raw;
  const next = {
    displayName: current2.displayName,
    avatar: current2.avatar,
    theme: current2.theme,
    reducedMotion: current2.reducedMotion,
    notifications: { ...current2.notifications },
    workspace: { ...current2.workspace }
  };
  if ("displayName" in obj) {
    if (typeof obj.displayName !== "string") {
      return { ok: false, error: "Display name must be text" };
    }
    const clean = obj.displayName.trim().replace(/\s+/g, " ");
    if (!clean || clean.length > 60) {
      return { ok: false, error: "Display name must be 1\u201360 characters" };
    }
    next.displayName = clean;
  }
  if ("avatar" in obj) {
    if (obj.avatar === null || obj.avatar === "") {
      next.avatar = null;
    } else if (isValidAvatarDataUrl(obj.avatar)) {
      next.avatar = obj.avatar;
    } else {
      return {
        ok: false,
        error: "Avatar must be a PNG, JPG, or WebP image under 250 KB"
      };
    }
  }
  if ("theme" in obj) {
    if (THEME_OPTIONS.includes(obj.theme)) {
      next.theme = obj.theme;
    } else {
      return { ok: false, error: "Invalid theme preference" };
    }
  }
  if ("reducedMotion" in obj) {
    if (typeof obj.reducedMotion !== "boolean") {
      return { ok: false, error: "Reduced motion must be true or false" };
    }
    next.reducedMotion = obj.reducedMotion;
  }
  if ("notifications" in obj) {
    if (!obj.notifications || typeof obj.notifications !== "object" || Array.isArray(obj.notifications)) {
      return { ok: false, error: "Invalid notification preferences" };
    }
    const n = obj.notifications;
    for (const k of [
      "approvals",
      "overdueTasks",
      "rejections",
      "emailAlerts"
    ]) {
      if (k in n) {
        if (typeof n[k] !== "boolean") {
          return { ok: false, error: `Invalid value for ${k}` };
        }
        next.notifications[k] = n[k];
      }
    }
  }
  if ("workspace" in obj) {
    if (!obj.workspace || typeof obj.workspace !== "object" || Array.isArray(obj.workspace)) {
      return { ok: false, error: "Invalid workspace preferences" };
    }
    const w = obj.workspace;
    if ("landingPage" in w) {
      if (LANDING_PAGES.some((p) => p.path === w.landingPage)) {
        next.workspace.landingPage = w.landingPage;
      } else {
        return { ok: false, error: "Invalid landing page" };
      }
    }
    if ("dateFormat" in w) {
      if (DATE_FORMATS.includes(w.dateFormat)) {
        next.workspace.dateFormat = w.dateFormat;
      } else {
        return { ok: false, error: "Invalid date format" };
      }
    }
    if ("density" in w) {
      if (DENSITY_OPTIONS.includes(w.density)) {
        next.workspace.density = w.density;
      } else {
        return { ok: false, error: "Invalid display density" };
      }
    }
  }
  return { ok: true, value: next };
}

// src/smartDefaults.ts
var WORKFLOW_OPTIONS = [
  {
    id: "artwork",
    label: "Artwork",
    short: "Artwork",
    hint: "Design creation or modification",
    routeLabel: "Routes to Design Studio"
  },
  {
    id: "digital_proof",
    label: "Digital Proof",
    short: "Digital",
    hint: "Supplier PDF or render check",
    routeLabel: "Parallel review"
  },
  {
    id: "cromalin",
    label: "Cromalin",
    short: "Cromalin",
    hint: "Hard-copy color calibration",
    routeLabel: "Parallel review"
  },
  {
    id: "cylinder_proof",
    label: "Cylinder",
    short: "Cylinder",
    hint: "Gravure engraving & dieline",
    routeLabel: "Parallel review"
  }
];
var CHANNEL_OPTIONS = [
  {
    label: "Packaging & Labels",
    category: "Labels",
    desc: "Bottles, pouches, cartons, labels"
  },
  {
    label: "P.O.S.M",
    category: "POSM",
    desc: "Displays, wobblers, shelf strips"
  },
  {
    label: "Branding",
    category: "Branding",
    desc: "Guidelines, fleet livery, uniforms"
  },
  {
    label: "Miscellaneous",
    category: "Misc",
    desc: "Holograms, tamper seals, tags"
  }
];
var COMPANY_PRESETS = ["Zad Holding", "QFM", "QBake", "Dandy", "Al-Maha"];
var COMPANY_BRAND_MAP = {
  "Zad Holding": ["AL RAI", "ZAIN", "Zad"],
  QFM: ["QFM", "Al Maha", "Zad Gold"],
  QBake: ["QBake", "QBake Brioche", "QBake Artisanal"],
  Dandy: ["Dandy", "Dandy Fresh", "Dandy Gold"],
  "Al-Maha": ["Al-Maha", "Al-Maha Dairy"]
};
var SUPPLIER_PRESETS = [
  "Gulf Packaging & Printing Co.",
  "Qatar Flexible Packaging",
  "Al Raya Print & Pack",
  "Doha Corrugated Boxes",
  "Oryx Labels & Sleeves"
];
var PRODUCT_CATEGORY_PRESETS = [
  "Cooking Oil",
  "Flour & Grains",
  "Bakery & Pastries",
  "Dairy & Juice",
  "Rice & Pulses",
  "Condiments & Sauces",
  "Beverages",
  "Retail Display & POSM"
];
var REVIEWABLE_DEPTS = [
  "Quality",
  "Arabic",
  "Production",
  "Marketing",
  "Design",
  "Procurement"
];
function uniqueStrings(list) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const raw of list) {
    const val = (raw || "").trim();
    if (!val || val === "Sample range") continue;
    const key2 = val.toLowerCase();
    if (seen.has(key2)) continue;
    seen.add(key2);
    out.push(val);
  }
  return out;
}
function formatPackSize(raw) {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(ml|l|g|kg|gm|ltr|pcs|pack)$/i);
  if (!m) return raw.trim();
  const num = m[1];
  const u = m[2].toLowerCase();
  const unit = u === "l" || u === "ltr" ? "L" : u === "kg" ? "Kg" : u === "gm" || u === "g" ? "g" : u === "ml" ? "ml" : u;
  return `${num} ${unit}`;
}
function collectKnownBrands(projects) {
  const presetBrands = Object.values(COMPANY_BRAND_MAP).flat();
  return uniqueStrings([...projects.map((p) => p.brand), ...presetBrands]);
}
function collectKnownCompanies(projects) {
  return uniqueStrings([...projects.map((p) => p.company), ...COMPANY_PRESETS]);
}
function collectKnownSuppliers(projects) {
  return uniqueStrings([
    ...projects.map((p) => p.supplier).filter((s) => !isInternalDesignName(s)),
    ...SUPPLIER_PRESETS
  ]);
}

// server/extractWorkflow.ts
var WORKFLOW_TYPES = [
  "artwork",
  "digital_proof",
  "cromalin",
  "cylinder_proof"
];
var PRIORITIES = ["Normal", "High", "Urgent"];
var CHANNELS = CHANNEL_OPTIONS.map((c) => c.label);
function cleanStr(v, maxLen = 200) {
  if (typeof v !== "string") return void 0;
  const trimmed = v.replace(/\s+/g, " ").trim();
  if (!trimmed) return void 0;
  return trimmed.slice(0, maxLen);
}
function normalizeWorkflowType(v) {
  if (typeof v !== "string") return void 0;
  const s = v.trim().toLowerCase().replace(/[-\s]+/g, "_");
  if (WORKFLOW_TYPES.includes(s)) return s;
  const matched = WORKFLOW_OPTIONS.find(
    (o) => [o.label, o.short, o.id.replaceAll("_", " ")].some(
      (k) => k.toLowerCase() === v.trim().toLowerCase()
    )
  );
  return matched?.id;
}
function normalizeChannel(v) {
  if (typeof v !== "string") return void 0;
  const low = v.trim().toLowerCase();
  const exact = CHANNELS.find((c) => c.toLowerCase() === low);
  if (exact) return exact;
  if (/posm|display|wobbler|shelf|stand|poster/.test(low)) return "P.O.S.M";
  if (/brand|fleet|uniform|signage/.test(low)) return "Branding";
  if (/misc|hologram|seal|tag|sticker/.test(low)) return "Miscellaneous";
  if (/pack|label|pouch|bottle|carton/.test(low)) return "Packaging & Labels";
  return void 0;
}
function normalizePriority(v) {
  if (typeof v !== "string") return void 0;
  const low = v.trim().toLowerCase();
  if (low === "urgent" || low === "rush" || low === "asap") return "Urgent";
  if (low === "high") return "High";
  if (low === "normal" || low === "standard") return "Normal";
  return PRIORITIES.find((p) => p.toLowerCase() === low);
}
function normalizeStageVersion(v) {
  if (typeof v !== "string" && typeof v !== "number") return void 0;
  const m = String(v).match(/(\d{1,2})/);
  if (!m) return void 0;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num < 1 || num > 99) return void 0;
  return `v.${num}`;
}
function sanitizeExtractedWorkflow(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw;
  const workflowType = normalizeWorkflowType(r.workflowType);
  const priority = normalizePriority(r.priority);
  const artworkChannel = normalizeChannel(r.artworkChannel);
  const subRaw = cleanStr(
    r.submissionType ?? r.artworkSubtype ?? r.proofSubtype,
    40
  );
  let artworkSubtype;
  let proofSubtype;
  if (subRaw) {
    const isRev = /rev|mod|upd|edit|change|amend|v\.?\s*[2-9]/i.test(subRaw);
    artworkSubtype = isRev ? "Modify" : "New";
    proofSubtype = isRev ? "Revision" : "New";
  }
  const rawPack = cleanStr(r.packSize, 40);
  const packSize = rawPack ? formatPackSize(rawPack) : void 0;
  const selectedDepts = Array.isArray(r.selectedDepts) ? Array.from(
    new Set(
      r.selectedDepts.map(
        (d) => typeof d === "string" ? REVIEWABLE_DEPTS.find(
          (dept) => dept.toLowerCase() === d.trim().toLowerCase()
        ) : void 0
      ).filter((d) => Boolean(d))
    )
  ) : void 0;
  let deadlineHours;
  if (typeof r.deadlineHours === "number" && Number.isFinite(r.deadlineHours) && r.deadlineHours >= 1 && r.deadlineHours <= 24 * 60) {
    deadlineHours = Math.round(r.deadlineHours);
  }
  const out = {
    title: cleanStr(r.title ?? r.description, 160),
    sku: cleanStr(r.sku, 40)?.toUpperCase(),
    brand: cleanStr(r.brand, 80),
    company: cleanStr(r.company, 80),
    packSize,
    supplier: cleanStr(r.supplier, 120),
    productCategory: cleanStr(r.productCategory, 80),
    deliverables: cleanStr(r.deliverables, 160),
    workflowType,
    artworkSubtype,
    proofSubtype,
    artworkChannel,
    priority,
    stageVersion: normalizeStageVersion(r.stageVersion),
    selectedDepts: selectedDepts?.length ? selectedDepts : void 0,
    deadlineHours,
    remarks: cleanStr(r.remarks, 500)
  };
  return Object.fromEntries(
    Object.entries(out).filter(([, v]) => v !== void 0)
  );
}
function normalizeMatchText(v) {
  return v.toLowerCase().replace(/[_.\-/,:;()&]+/g, " ").replace(/\s+/g, " ").trim();
}
function matchFromList(text, list) {
  const norm = ` ${normalizeMatchText(text)} `;
  const sorted = [...list].sort((a, b) => b.length - a.length);
  for (const item of sorted) {
    const token = normalizeMatchText(item);
    if (token.length < 2) continue;
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|\\s)${escaped}(\\s|$)`, "i").test(norm)) return item;
  }
  return void 0;
}
function heuristicExtractWorkflow(requestText, hints) {
  const text = requestText.trim();
  if (!text) return {};
  const entries = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([^:]{1,40}):\s*(.+)$/);
    if (m && m[2].trim()) {
      entries[m[1].trim().toLowerCase()] = m[2].trim();
    }
  }
  const lower = text.toLowerCase();
  const skuEntry = entries.itemcode || entries["item code"] || entries["sku code"] || entries.sku;
  const skuRegex = text.match(
    /\b((?:SKU|ART|WF|QFI|QFM|QB|AR|ZN|FGF[A-Z]*)[-\s]?\d{2,8}|[A-Z]{3,6}\d{3,6})\b/i
  );
  const sku = skuEntry ? officialCode(skuEntry) ? skuEntry.toUpperCase() : void 0 : skuRegex?.[1]?.replace(/\s+/g, "-").toUpperCase();
  const companyEntry = entries.company;
  const catalogProduct = sku ? hints.products.find(
    (p) => p.sku.toLowerCase() === sku.toLowerCase() && (!companyEntry || p.company.toLowerCase() === companyEntry.toLowerCase())
  ) : void 0;
  let workflowType = normalizeWorkflowType(entries["workflow type"]);
  if (!workflowType) {
    if (/\bcromalin\b/.test(lower)) workflowType = "cromalin";
    else if (/\bcylinder\b|\bgravure\b/.test(lower))
      workflowType = "cylinder_proof";
    else if (/\bdigital\s*proof\b|\bproof\b|\bpdf\b|\bprepress\b/.test(lower))
      workflowType = "digital_proof";
    else if (/\bartwork\b|\bkeyline\b|\bdieline\b|\bdesign\b/.test(lower))
      workflowType = "artwork";
  }
  const subText = entries["submission type"] || "";
  const isRevision = /revision|modify|revise|update|change|amend|v\.?\s*[2-9]/i.test(
    subText || lower
  );
  const artworkSubtype = subText || isRevision ? isRevision ? "Modify" : "New" : void 0;
  const proofSubtype = subText || isRevision ? isRevision ? "Revision" : "New" : void 0;
  const packEntry = entries["pack size"] || entries.pack;
  const packRegex = text.match(/\b(\d+(?:\.\d+)?)\s?(ml|ltr|l|kg|gm|g|pcs)\b/i);
  const packSize = packEntry ? formatPackSize(packEntry) : packRegex ? formatPackSize(`${packRegex[1]}${packRegex[2]}`) : catalogProduct?.pack;
  const brand = entries.brand || matchFromList(text, hints.brands) || catalogProduct?.brand;
  const company = companyEntry || matchFromList(text, hints.companies) || catalogProduct?.company;
  const supplier = entries.supplier || matchFromList(text, hints.suppliers) || void 0;
  const productCategory = entries["product line"] || entries["product category"] || matchFromList(text, PRODUCT_CATEGORY_PRESETS) || catalogProduct?.category;
  const priority = normalizePriority(entries.priority) || (/\burgent\b|\basap\b|\brush\b|\btoday\b|\bemergency\b/.test(lower) ? "Urgent" : /\bhigh\s*priority\b|\bimportant\b|\bsoon\b/.test(lower) ? "High" : void 0);
  const artworkChannel = normalizeChannel(
    entries.channel || entries.category || text
  );
  const verMatch = lower.match(/\b(?:v|ver|version|rev)\.?\s?(\d{1,2})\b/);
  const stageVersion = verMatch ? `v.${Number(verMatch[1])}` : void 0;
  const selectedDepts = REVIEWABLE_DEPTS.filter(
    (d) => new RegExp(`\\b${d.toLowerCase()}\\b`).test(lower)
  );
  let title = entries.description || entries.title || catalogProduct?.title;
  if (!title) {
    const firstMeaningfulLine = text.split(/\r?\n/).map(
      (l) => l.replace(/^(subject|re|fw|fwd|hi|hello|dear)\s*[:,-]?\s*/i, "").trim()
    ).find(
      (l) => l.length >= 4 && !/^(thanks|regards|best|sincerely)/i.test(l)
    );
    if (firstMeaningfulLine) {
      title = firstMeaningfulLine.slice(0, 96);
    }
  }
  return sanitizeExtractedWorkflow({
    title,
    sku,
    brand,
    company,
    packSize,
    supplier,
    productCategory,
    deliverables: entries.deliverables || catalogProduct?.packaging,
    workflowType,
    submissionType: artworkSubtype || proofSubtype,
    artworkChannel,
    priority,
    stageVersion,
    selectedDepts: selectedDepts.length ? selectedDepts : void 0,
    remarks: entries.remarks || text
  });
}
async function extractWorkflowFromRequest(requestText, hints, options) {
  const apiKey = (options?.apiKey ?? process.env.DEEPSEEK_API_KEY ?? "").trim();
  const model = deepseekModel();
  const heuristic = heuristicExtractWorkflow(requestText, hints);
  const tokens = new Set(requestText.toUpperCase().split(/[^A-Z0-9_-]+/));
  const matches = hints.products.filter((p) => tokens.has(p.sku.toUpperCase()));
  const lines = requestText.split(/[\n;]+/).map((s) => s.trim()).filter(
    (s) => /\d(?:[.,]\d+)?\s*(?:ml|l|kg|g|ltr)\b/i.test(s) && /[a-z]{3}/i.test(s.replace(/pack size|sku size/i, ""))
  );
  const products = matches.length > 1 ? matches.map((p) => ({
    sku: p.sku,
    title: p.title,
    brand: p.brand,
    packSize: p.pack,
    company: p.company
  })) : lines.length > 1 ? lines.map((line) => ({
    ...heuristicExtractWorkflow(line, hints),
    title: line.replace(/^[-•\s]+/, "")
  })) : void 0;
  function fallback(diagnostic) {
    if (apiKey) console.warn("[ARTFLOW extraction]", model, diagnostic);
    return {
      source: "fallback",
      products,
      model,
      diagnostic,
      reason: apiKey ? "upstream_error" : "missing_api_key",
      extracted: heuristic
    };
  }
  if (!apiKey) return fallback("API key missing on server");
  const fetchFn = options?.fetchImpl ?? fetch;
  const systemPrompt = `You extract structured packaging & artwork workflow requests for Qatar Foods Industries (QFI / ARTFLOW).
Input may be a messy procurement email, quick rough scribble, WhatsApp paste, or spoken voice transcript.
Return ONLY a valid JSON object (no markdown fences) using these optional keys:
- "products": only for multiple distinct products, an array of objects with title, sku, brand, company, packSize, supplier and workflowType where stated. One row per pack size. Keep shared settings at the top level.
- "title": string (concise product/artwork title, e.g. "Zain Corn Oil 5L Front Label")
- "sku": string (uppercase SKU/product code if mentioned)
- "brand": string (brand name, e.g. "AL RAI", "ZAIN", "Zad", "QFM", "QBake", "Dandy", "Al-Maha")
- "company": string (e.g. "Zad Holding", "QFI", "QFM", "QBake", "Dandy", "Al-Maha")
- "packSize": string (e.g. "500 ml", "5 L", "1 Kg")
- "supplier": string (printing or packaging supplier if mentioned)
- "productCategory": string (choose best match from: ${PRODUCT_CATEGORY_PRESETS.join(", ")} or concise category)
- "deliverables": string (comma-separated items like "Front Label, Back Label" or pouch/carton)
- "workflowType": "artwork" | "digital_proof" | "cromalin" | "cylinder_proof"
- "submissionType": "New" | "Modify" | "Revision"
- "artworkChannel": "Packaging & Labels" | "P.O.S.M" | "Branding" | "Miscellaneous"
- "priority": "Normal" | "High" | "Urgent"
- "stageVersion": string (e.g. "v.1", "v.2")
- "selectedDepts": array of zero or more of ["Quality", "Arabic", "Production", "Marketing", "Design", "Procurement"] ONLY if specific review departments are mentioned
- "deadlineHours": number (hours from now if a deadline/turnaround like "within 24 hours" or "urgent today" is clear)
- "remarks": string (concise clean summary of instructions/changes/notes, omitting email greetings/signatures)

Omit keys that are unknown or not stated. Never invent a fake SKU or supplier.`;
  const contextPayload = {
    knownCompanies: hints.companies.slice(0, 15),
    knownBrands: hints.brands.slice(0, 20),
    knownSuppliers: hints.suppliers.slice(0, 20),
    matchingCatalogSkus: hints.products.filter((p) => requestText.toLowerCase().includes(p.sku.toLowerCase())).slice(0, 5),
    rawRequest: requestText.slice(0, 12e3)
  };
  try {
    const response = await fetchFn(
      "https://api.deepseek.com/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          ...deepseekOptions(model),
          temperature: 0.1,
          max_tokens: 5e3,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: JSON.stringify(contextPayload) }
          ]
        }),
        signal: AbortSignal.timeout(18e3)
      }
    );
    if (!response.ok) {
      const label = {
        400: "request rejected",
        401: "API key rejected",
        402: "insufficient balance",
        403: "access denied",
        404: "model or endpoint unavailable",
        422: "invalid request settings",
        429: "rate limited"
      };
      return fallback(
        (label[response.status] || "service error") + " (HTTP " + response.status + ")"
      );
    }
    const payload = await response.json();
    const choice = payload?.choices?.[0];
    if (choice?.finish_reason === "length")
      return fallback("response truncated, try fewer products");
    const content = choice?.message?.content;
    if (typeof content !== "string" || !content.trim())
      return fallback("empty response");
    const parsed = JSON.parse(
      content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")
    );
    const sanitized = sanitizeExtractedWorkflow(parsed);
    const merged = {
      ...heuristic,
      ...sanitized,
      // Product identity must be supported by the request.
      sku: heuristic.sku || (sanitized.sku && officialCode(sanitized.sku) && requestText.toUpperCase().split(/[^A-Z0-9_./-]+/).includes(sanitized.sku) ? sanitized.sku : void 0)
    };
    const suggestions = parsed?.products;
    const rows = Array.isArray(suggestions) ? suggestions.map((raw) => {
      const row = sanitizeExtractedWorkflow(raw);
      if (row.sku && (!officialCode(row.sku) || !tokens.has(row.sku)))
        delete row.sku;
      return row;
    }).filter((r) => r.sku || r.title) : [];
    if (!rows.length && !Object.keys(sanitized).some(
      (k) => k !== "sku" || merged.sku === sanitized.sku
    ))
      return fallback("no usable fields");
    const useRows = rows.length > 1 && rows.length >= (products?.length || 0);
    if (products && !useRows) return fallback("incomplete batch response");
    return {
      products: useRows ? rows : void 0,
      source: "deepseek",
      model,
      extracted: merged
    };
  } catch (error) {
    if (error instanceof SyntaxError) return fallback("invalid JSON response");
    return fallback(
      error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "request timed out" : "connection failed"
    );
  }
}

// server/app.ts
async function openStore(dbPath) {
  try {
    const { DatabaseSync } = await import("node:sqlite");
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    const db = new DatabaseSync(dbPath);
    db.exec(
      "CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, mime TEXT, content BLOB); CREATE TABLE IF NOT EXISTS account_prefs(id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at INTEGER NOT NULL)"
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY, body TEXT NOT NULL)"
    );
    db.exec("create table if not exists workflow_drafts(id text primary key,title text,body text,updated_at text)");
    const listRecords = db.prepare("SELECT body FROM library ORDER BY rowid");
    const insertRecord = db.prepare("INSERT INTO library VALUES (?,?)");
    const saveStmt = db.prepare("INSERT OR REPLACE INTO projects VALUES (?,?)");
    const deleteProjectStmt = db.prepare("DELETE FROM projects WHERE id=?");
    const listStmt = db.prepare("SELECT body FROM projects ORDER BY rowid DESC");
    const getStmt = db.prepare("SELECT body FROM projects WHERE id=?");
    const fileGetStmt = db.prepare("SELECT mime, content FROM files WHERE id=?");
    const fileSaveStmt = db.prepare("INSERT OR REPLACE INTO files VALUES (?,?,?)");
    const fileDeleteStmt = db.prepare("DELETE FROM files WHERE id=?");
    const prefGetStmt = db.prepare(
      "SELECT body, updated_at FROM account_prefs WHERE id=?"
    );
    const prefSaveStmt = db.prepare(
      "INSERT OR REPLACE INTO account_prefs VALUES (?,?,?)"
    );
    return {
      kind: "sqlite",
      drafts: () => db.prepare("select id,title,updated_at from workflow_drafts order by updated_at desc").all(),
      draft: (id) => JSON.parse(String(db.prepare("select body from workflow_drafts where id=?").get(id)?.body || "null")),
      saveDraft: (id, title, body) => {
        db.prepare("insert into workflow_drafts values(?,?,?,?)").run(id, title, JSON.stringify(body), (/* @__PURE__ */ new Date()).toISOString());
      },
      removeDraft: (id) => {
        db.prepare("delete from workflow_drafts where id=?").run(id);
      },
      assignCode: (id, sku) => {
        db.prepare("update library set body=json_set(body,'$.sku',?) where id=?").run(sku, id);
      },
      registrations: () => listRecords.all().map((row) => JSON.parse(String(row.body))),
      register: (r) => {
        insertRecord.run(recordId(r), JSON.stringify(r));
      },
      listProjects: () => listStmt.all().map((r) => JSON.parse(String(r.body))),
      getProject: (id) => {
        const row = getStmt.get(id);
        return row ? JSON.parse(String(row.body)) : void 0;
      },
      saveProject: (p) => {
        saveStmt.run(p.id, JSON.stringify(p));
      },
      deleteProject: (id) => {
        deleteProjectStmt.run(id);
      },
      getFile: (id) => {
        const row = fileGetStmt.get(id);
        if (!row) return void 0;
        return {
          mime: String(row.mime),
          content: Buffer.from(row.content)
        };
      },
      saveFile: (id, mime, content) => {
        fileSaveStmt.run(id, mime, content);
      },
      deleteFile: (id) => {
        fileDeleteStmt.run(id);
      },
      getAccountPrefs: (accountId) => {
        const row = prefGetStmt.get(accountId);
        if (!row) return void 0;
        return {
          preferences: JSON.parse(String(row.body)),
          updatedAt: Number(row.updated_at)
        };
      },
      saveAccountPrefs: (accountId, prefs) => {
        const updatedAt = Date.now();
        prefSaveStmt.run(accountId, JSON.stringify(prefs), updatedAt);
        return { preferences: prefs, updatedAt };
      },
      async transaction(fn) {
        db.exec("BEGIN IMMEDIATE");
        try {
          const out = await fn(this);
          db.exec("COMMIT");
          return out;
        } catch (err) {
          db.exec("ROLLBACK");
          throw err;
        }
      }
    };
  } catch {
    const drafts = /* @__PURE__ */ new Map();
    const library = [];
    const projects = /* @__PURE__ */ new Map();
    const files = /* @__PURE__ */ new Map();
    const prefsMap = /* @__PURE__ */ new Map();
    return {
      kind: "memory",
      drafts: () => [...drafts.values()].map(({ body, ...row }) => row),
      draft: (id) => drafts.get(id)?.body,
      saveDraft: (id, title, body) => {
        drafts.set(id, { id, title, body, updated_at: (/* @__PURE__ */ new Date()).toISOString() });
      },
      removeDraft: (id) => {
        drafts.delete(id);
      },
      assignCode: (id, sku) => {
        for (const r of library) if (r.kind === "product" && r.productId === id) r.sku = sku;
      },
      registrations: () => library,
      register: (r) => {
        library.push(r);
      },
      listProjects: () => [...projects.values()].reverse(),
      getProject: (id) => projects.get(id),
      saveProject: (p) => {
        projects.delete(p.id);
        projects.set(p.id, p);
      },
      deleteProject: (id) => {
        projects.delete(id);
      },
      getFile: (id) => files.get(id),
      saveFile: (id, mime, content) => {
        files.set(id, { mime, content });
      },
      deleteFile: (id) => {
        files.delete(id);
      },
      getAccountPrefs: (accountId) => prefsMap.get(accountId),
      saveAccountPrefs: (accountId, prefs) => {
        const entry = { preferences: prefs, updatedAt: Date.now() };
        prefsMap.set(accountId, entry);
        return entry;
      },
      async transaction(fn) {
        const snapshot = structuredClone({ library, projects, files, drafts });
        try {
          return await fn(this);
        } catch (error) {
          library.splice(0, library.length, ...snapshot.library);
          for (const k of ["projects", "files", "drafts"]) {
            const target = { projects, files, drafts }[k];
            target.clear();
            for (const [id, value] of snapshot[k]) target.set(id, value);
          }
          throw error;
        }
      }
    };
  }
}
async function createApp(options = {}) {
  const dev = options.dev ?? false;
  const demo = options.demo ?? dev;
  const empty = options.empty ?? false;
  const cleanEnv = (name) => {
    const raw = process.env[name];
    if (!raw) return "";
    return raw.trim().replace(/^(['"])(.*)\1$/, "$2").trim();
  };
  const defaultDbPath = process.env.VERCEL ? "/tmp/artflow.sqlite" : "data/artflow.sqlite";
  const envDbPath = cleanEnv("ARTFLOW_DB");
  const dbPath = options.dbPath ?? (demo && !process.env.VERCEL ? ":memory:" : process.env.VERCEL && (!envDbPath || !envDbPath.startsWith("/tmp/")) ? defaultDbPath : envDbPath || defaultDbPath);
  if (!demo && !cleanEnv("ADMIN_PASSWORD") && !cleanEnv("MARKETING_PASSWORD") && !cleanEnv("MARKETING_PIN") && !cleanEnv("ADMIN_PIN")) {
    throw startupError("AUTH_CONFIG");
  }
  const url = !demo && !options.dbPath && cleanEnv("ARTFLOW_DATABASE_URL");
  if (url && process.env.VERCEL && cleanEnv("SESSION_SECRET").length < 32)
    throw startupError("SESSION_CONFIG");
  const store = url ? await postgresStore(url) : await openStore(dbPath);
  if (demo && !empty && (await store.listProjects()).length === 0) {
    for (const p of examples(Date.now())) {
      await store.saveProject(p);
    }
  }
  const app = express();
  app.disable("x-powered-by");
  const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
  const SESSION_COOKIE_NAME = "artflow_session";
  const PIN_ROLES = ["Admin", "Marketing", "Guest"];
  const DEMO_PIN_HASHES = {
    Admin: {
      salt: "artflow-demo-salt-admin",
      digestHex: "83afa95f6e19d8c5af63d48d0fa92bb9be394994e79924a55f44083ef493d5f0"
    },
    Marketing: {
      salt: "artflow-demo-salt-marketing",
      digestHex: "27ebc4a44701d2368e6a3080a6d4f4676b416c87cdfe1b13fcdcde84c775ad4c"
    },
    Guest: {
      salt: "artflow-demo-salt-guest",
      digestHex: "5fc95a6fb31288a68df9f3106c2e409fdda48f64ddb920a03165fa5bb4a0b415"
    }
  };
  const sessionSecret = (() => {
    const envSecret = cleanEnv("SESSION_SECRET");
    if (envSecret) {
      return createHmac("sha256", "artflow-env-secret").update(envSecret).digest();
    }
    const envSeedParts = [
      cleanEnv("ADMIN_PIN"),
      cleanEnv("MARKETING_PIN"),
      cleanEnv("GUEST_PIN"),
      cleanEnv("ADMIN_PASSWORD"),
      cleanEnv("MARKETING_PASSWORD"),
      cleanEnv("DEEPSEEK_API_KEY"),
      cleanEnv("VERCEL_PROJECT_ID"),
      cleanEnv("VERCEL_ORG_ID"),
      cleanEnv("VERCEL_PROJECT_PRODUCTION_URL")
    ].filter(Boolean);
    if (process.env.VERCEL && envSeedParts.length > 0) {
      return createHmac("sha256", "artflow-vercel-deployment-key").update(envSeedParts.join("|")).digest();
    }
    const keyDir = dbPath && dbPath !== ":memory:" ? dirname(dbPath) : join(tmpdir(), "artflow-keys");
    const keyFile = join(keyDir, ".artflow-session.key");
    try {
      if (existsSync(keyFile)) {
        const existing = readFileSync(keyFile, "utf8").trim();
        if (existing.length >= 32) {
          return Buffer.from(existing, "hex");
        }
      }
      mkdirSync(keyDir, { recursive: true });
      const generated = randomBytes(32).toString("hex");
      writeFileSync(keyFile, generated, { mode: 384 });
      return Buffer.from(generated, "hex");
    } catch {
      return randomBytes(32);
    }
  })();
  const revokedTokens = /* @__PURE__ */ new Map();
  const pinAttempts = /* @__PURE__ */ new Map();
  function readCookie(req, name) {
    const raw = req.headers.cookie;
    if (!raw) return void 0;
    for (const part of raw.split(";")) {
      const eq = part.indexOf("=");
      if (eq <= 0) continue;
      if (part.slice(0, eq).trim() === name) {
        try {
          return decodeURIComponent(part.slice(eq + 1).trim());
        } catch {
          return void 0;
        }
      }
    }
    return void 0;
  }
  function isHttpsRequest(req) {
    const proto = (req.get("x-forwarded-proto") || "").split(",")[0].trim();
    return req.secure || proto === "https";
  }
  function cookieAttributes(req, maxAgeSec) {
    const https = isHttpsRequest(req);
    const parts = [
      "Path=/",
      "HttpOnly",
      `Max-Age=${maxAgeSec}`,
      https ? "SameSite=None" : "SameSite=Lax"
    ];
    if (https) parts.push("Secure");
    return parts.join("; ");
  }
  function isPinEnabledForAnyRole() {
    if (demo) return true;
    return Boolean(
      cleanEnv("ADMIN_PIN") || cleanEnv("MARKETING_PIN") || cleanEnv("GUEST_PIN")
    );
  }
  function verifyRolePin(role, pin) {
    const envPin = cleanEnv(role.toUpperCase() + "_PIN");
    if (envPin) {
      const salt = `artflow-env-${role}`;
      const a = scryptSync(pin, salt, 32);
      const b = scryptSync(envPin, salt, 32);
      return a.length === b.length && timingSafeEqual(a, b);
    }
    if (!demo) return false;
    const entry = DEMO_PIN_HASHES[role];
    const actual = scryptSync(pin, entry.salt, 32);
    const expected = Buffer.from(entry.digestHex, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }
  function issueSessionToken(role) {
    const jti = randomUUID();
    const expiresAt = Date.now() + SESSION_TTL_MS;
    const payload = Buffer.from(
      JSON.stringify({ role, jti, exp: expiresAt }),
      "utf8"
    ).toString("base64url");
    const sig = createHmac("sha256", sessionSecret).update(payload).digest("base64url");
    return { token: `${payload}.${sig}`, jti, expiresAt };
  }
  function verifySessionToken(token) {
    const dot = token.indexOf(".");
    if (dot <= 0) return null;
    const payload = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    if (!payload || !sig) return null;
    const expectedSig = createHmac("sha256", sessionSecret).update(payload).digest("base64url");
    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(payload, "base64url").toString("utf8")
      );
      if (typeof parsed.role !== "string" || !PIN_ROLES.includes(parsed.role) || typeof parsed.jti !== "string" || typeof parsed.exp !== "number") {
        return null;
      }
      const now = Date.now();
      if (parsed.exp <= now) return null;
      for (const [oldJti, exp] of revokedTokens) {
        if (exp <= now) revokedTokens.delete(oldJti);
      }
      if (revokedTokens.has(parsed.jti)) return null;
      return { role: parsed.role, jti: parsed.jti, exp: parsed.exp };
    } catch {
      return null;
    }
  }
  const makeJsonMiddleware = (middleware) => (req, res, next) => {
    if (typeof req.body === "string") {
      try {
        req.body = req.body.trim() ? JSON.parse(req.body) : {};
        return next();
      } catch {
        return res.status(400).json({ error: "Invalid JSON body." });
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        const text = req.body.toString("utf8").trim();
        req.body = text ? JSON.parse(text) : {};
        return next();
      } catch {
        return res.status(400).json({ error: "Invalid JSON body." });
      }
    }
    if (req.body && typeof req.body === "object") {
      return next();
    }
    return middleware(req, res, next);
  };
  const prefsBody = express.json({ limit: "512kb" });
  const parseSmallJson = makeJsonMiddleware(prefsBody);
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "GET" && (req.get("X-Artflow") !== "1" || req.get("sec-fetch-site") === "cross-site"))
      return res.sendStatus(403);
    if (req.method === "GET" && req.path === "/auth/mode" || req.method === "POST" && req.path === "/auth/login") {
      return next();
    }
    const rawAuthHeader = req.get("Authorization") ?? "";
    const cookieToken = readCookie(req, SESSION_COOKIE_NAME);
    let role = "Admin";
    let authProvider = demo ? "demo" : "basic";
    let verifiedJti;
    let verifiedExp;
    if (rawAuthHeader.startsWith("Bearer ")) {
      const session = verifySessionToken(rawAuthHeader.slice(7).trim());
      if (!session) return res.sendStatus(401);
      role = session.role;
      authProvider = "pin";
      verifiedJti = session.jti;
      verifiedExp = session.exp;
    } else if (cookieToken) {
      const session = verifySessionToken(cookieToken);
      if (session) {
        role = session.role;
        authProvider = "pin";
        verifiedJti = session.jti;
        verifiedExp = session.exp;
      } else if (demo && req.get("X-Demo-Role")) {
        const hdrRole = req.get("X-Demo-Role");
        role = hdrRole === "Marketing" ? "Marketing" : hdrRole === "Guest" ? "Guest" : "Admin";
      } else {
        res.setHeader(
          "Set-Cookie",
          `${SESSION_COOKIE_NAME}=; ${cookieAttributes(req, 0)}`
        );
        return res.sendStatus(401);
      }
    } else if (demo) {
      const hdrRole = req.get("X-Demo-Role");
      role = hdrRole === "Marketing" ? "Marketing" : hdrRole === "Guest" ? "Guest" : "Admin";
    } else {
      const auth = Buffer.from(
        rawAuthHeader.split(" ")[1] ?? "",
        "base64"
      ).toString();
      role = auth.startsWith("marketing:") ? "Marketing" : "Admin";
      const secret = process.env[role.toUpperCase() + "_PASSWORD"];
      const expected = Buffer.from(role.toLowerCase() + ":" + secret);
      if (!secret || expected.length !== Buffer.byteLength(auth) || !timingSafeEqual(expected, Buffer.from(auth))) {
        return res.set("WWW-Authenticate", 'Basic realm="ARTFLOW"').sendStatus(401);
      }
    }
    if (store.kind === "postgres" && role === "Guest" && req.path.startsWith("/files/"))
      return res.sendStatus(403);
    const isPersonalMutation = req.method === "PUT" && req.path === "/account/preferences" || req.method === "POST" && req.path === "/auth/signout";
    if (req.method !== "GET" && !isPersonalMutation && role !== "Marketing")
      return res.sendStatus(403);
    const baseName = demo ? role === "Admin" ? "Demo Admin" : role === "Marketing" ? "Demo Marketing" : "Guest Viewer" : process.env[role.toUpperCase() + "_NAME"] || (role === "Guest" ? "Guest Viewer" : role);
    const identity = {
      id: demo ? `demo:${role}` : authProvider === "pin" ? `pin:${role.toLowerCase()}` : `basic:${role.toLowerCase()}`,
      role,
      name: baseName,
      email: role === "Admin" ? "admin@qfi.qa" : role === "Marketing" ? "marketing@qfi.qa" : "guest@qfi.qa",
      designation: role === "Admin" ? "Operations & Quality Oversight" : role === "Marketing" ? "Brand & Packaging Coordinator" : "Read-Only Workspace Access",
      company: "Qatar Foods Industries",
      demo,
      authProvider
    };
    res.locals.identity = identity;
    res.locals.sessionJti = verifiedJti;
    res.locals.sessionExp = verifiedExp;
    res.locals.user = {
      role,
      name: baseName,
      demo
    };
    next();
  });
  app.get("/api/auth/mode", (req, res) => {
    const rawAuth = req.get("Authorization") ?? "";
    const bearer = rawAuth.startsWith("Bearer ") ? rawAuth.slice(7).trim() : "";
    const cookie = readCookie(req, SESSION_COOKIE_NAME);
    const token = bearer || cookie;
    const session = token ? verifySessionToken(token) : null;
    if (!session && cookie) {
      res.setHeader(
        "Set-Cookie",
        `${SESSION_COOKIE_NAME}=; ${cookieAttributes(req, 0)}`
      );
    }
    res.json({
      demo,
      pinEnabled: isPinEnabledForAnyRole(),
      roles: ["Admin", "Marketing", "Guest"],
      authenticated: Boolean(session),
      role: session?.role ?? null
    });
  });
  app.post("/api/auth/login", parseSmallJson, (req, res) => {
    if (!isPinEnabledForAnyRole()) {
      return res.status(403).json({
        error: "PIN sign-in is disabled. Use HTTP Basic authentication."
      });
    }
    const rawRole = req.body?.role;
    const rawPin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
    if (typeof rawRole !== "string" || !PIN_ROLES.includes(rawRole)) {
      return res.status(400).json({ error: "Select Admin, Marketing, or Guest." });
    }
    if (!/^\d{4}$/.test(rawPin)) {
      return res.status(400).json({ error: "Enter a valid 4-digit PIN." });
    }
    const role = rawRole;
    const clientIp = req.ip || req.socket.remoteAddress || "local";
    const attemptKey = `${clientIp}:${role}`;
    const now = Date.now();
    const bucket = pinAttempts.get(attemptKey);
    if (bucket && bucket.resetAt > now && bucket.count >= 5) {
      const waitSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1e3));
      return res.status(429).json({
        error: `Too many failed attempts. Try again in ${waitSec}s.`
      });
    }
    if (bucket && bucket.resetAt <= now) {
      pinAttempts.delete(attemptKey);
    }
    if (!verifyRolePin(role, rawPin)) {
      const cur = pinAttempts.get(attemptKey);
      if (!cur || cur.resetAt <= now) {
        pinAttempts.set(attemptKey, { count: 1, resetAt: now + 6e4 });
      } else {
        cur.count += 1;
      }
      return res.status(401).json({ error: `Incorrect 4-digit PIN for ${role}.` });
    }
    pinAttempts.delete(attemptKey);
    const { token, expiresAt } = issueSessionToken(role);
    const maxAgeSec = Math.floor(SESSION_TTL_MS / 1e3);
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieAttributes(req, maxAgeSec)}`
    );
    return res.json({ ok: true, token, role, expiresAt });
  });
  function buildIntegrations() {
    return [
      {
        id: "googleSheets",
        name: "Google Sheets",
        status: "not_connected",
        label: "Not connected",
        detail: "Preferences are saved in local app storage until sheet sync is configured."
      },
      {
        id: "fileStorage",
        name: "File storage",
        status: "connected",
        label: store.kind === "postgres" ? "PostgreSQL active" : store.kind === "sqlite" ? "SQLite active" : "In-memory active",
        detail: store.kind !== "memory" ? "Attachments and preferences are stored in the server database." : "Demo mode uses temporary in-memory storage that resets on restart."
      },
      {
        id: "email",
        name: "Email alerts",
        status: "not_connected",
        label: "Not configured",
        detail: "Alert preferences are saved per account. Outbound email delivery requires a mail provider."
      }
    ];
  }
  app.get("/api/account/preferences", async (_req, res) => {
    const identity = res.locals.identity;
    const stored = await store.getAccountPrefs(identity.id);
    const preferences = stored?.preferences ?? defaultPreferencesFor(identity);
    res.json({
      identity,
      preferences,
      integrations: buildIntegrations(),
      version: APP_VERSION,
      updatedAt: stored?.updatedAt ?? null
    });
  });
  app.put(
    "/api/account/preferences",
    parseSmallJson,
    async (req, res) => {
      const identity = res.locals.identity;
      const badKey = hasPrivilegedKey(req.body);
      if (badKey) {
        return res.status(403).json({
          error: `Cannot modify protected account field: ${badKey}`
        });
      }
      const existing = (await store.getAccountPrefs(identity.id))?.preferences ?? defaultPreferencesFor(identity);
      const merged = validateAndMergePreferences(req.body, existing);
      if (!merged.ok) {
        return res.status(400).json({ error: merged.error });
      }
      const saved = await store.saveAccountPrefs(identity.id, merged.value);
      res.json({
        identity,
        preferences: saved.preferences,
        integrations: buildIntegrations(),
        version: APP_VERSION,
        updatedAt: saved.updatedAt
      });
    }
  );
  app.post("/api/auth/signout", (req, res) => {
    const identity = res.locals.identity;
    if (typeof res.locals.sessionJti === "string" && typeof res.locals.sessionExp === "number") {
      revokedTokens.set(res.locals.sessionJti, res.locals.sessionExp);
    }
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=; ${cookieAttributes(req, 0)}`
    );
    res.json({ ok: true, authProvider: identity.authProvider });
  });
  const dailyBrief = createDailyBrief();
  app.get("/api/daily-brief", async (req, res) => {
    if (res.locals.user.role !== "Admin" || demo || req.get("X-Artflow") !== "1")
      return res.sendStatus(403);
    const projects = await store.listProjects();
    res.json(await dailyBrief(projects, Date.now()));
  });
  function isHttpsUrl(url2) {
    if (!url2) return false;
    try {
      return new URL(url2.trim()).protocol === "https:";
    } catch {
      return false;
    }
  }
  function isMasterArtworkStage(p, v) {
    const type = v?.type?.toLowerCase() || "";
    if (type.includes("cylinder") || type.includes("cromalin") || type.includes("digital")) {
      return false;
    }
    if (type.includes("artwork")) return true;
    return !p.workflow || p.workflow.workflowType === "artwork";
  }
  function isApprovedMasterVersion(p, versions, verIndex) {
    if (!versions.length) {
      return isMasterArtworkStage(p, void 0) && !p.state && Boolean(p.signed || p.closed);
    }
    const v = versions[verIndex];
    if (!v || !isMasterArtworkStage(p, v)) return false;
    const isLatest = verIndex === versions.length - 1;
    if (isLatest) {
      return !p.state && Boolean(p.signed || p.closed);
    }
    const rejected = v.gates.some((g) => g.status === "Rejected");
    const gatesApproved = v.gates.length > 0 && v.gates.every((g) => g.status === "Approved");
    return !rejected && gatesApproved;
  }
  function isApprovedMasterFileForGuest(projects, fileId) {
    if (!fileId) return false;
    for (const p of projects) {
      const hasApprovedRoot = p.items.length ? p.items.some((item) => isApprovedMasterVersion(p, item.versions, 0)) : isApprovedMasterVersion(p, [], 0);
      if (hasApprovedRoot && p.workflow?.attachmentId) {
        if (fileId === p.workflow.attachmentId) return true;
        if (fileId === p.workflow.attachmentId + "-thumb" && (!p.items.length || p.items.some((it) => Boolean(it.versions[0]?.thumbnail)))) {
          return true;
        }
      }
      for (const item of p.items) {
        for (let i = 0; i < item.versions.length; i++) {
          const v = item.versions[i];
          if (!v || !isApprovedMasterVersion(p, item.versions, i)) continue;
          if (v.file && (fileId === v.file || Boolean(v.thumbnail) && fileId === v.file + "-thumb")) {
            return true;
          }
        }
      }
    }
    return false;
  }
  function sanitizeProjectForGuest(p) {
    const cleanGate = (g) => ({
      owner: g.owner,
      start: g.start,
      due: g.due,
      status: g.status,
      end: g.end
    });
    const hasApprovedMasterRoot = p.items.length ? p.items.some((item) => isApprovedMasterVersion(p, item.versions, 0)) : isApprovedMasterVersion(p, [], 0);
    return {
      ...p,
      items: p.items.map((item) => ({
        name: item.name,
        versions: item.versions.map((v, verIndex) => {
          const allowMasterMedia = isApprovedMasterVersion(p, item.versions, verIndex);
          return {
            sample: v.sample,
            type: v.type,
            at: v.at,
            ...allowMasterMedia && v.file ? { file: v.file } : {},
            ...allowMasterMedia && v.image !== void 0 ? { image: v.image } : {},
            ...allowMasterMedia && v.thumbnail !== void 0 ? { thumbnail: v.thumbnail } : {},
            gates: v.gates.map(cleanGate),
            correction: v.correction ? cleanGate(v.correction) : void 0
          };
        })
      })),
      log: p.log.map((entry) => ({
        label: entry.label.split(" \xB7 ")[0] || entry.label,
        at: entry.at,
        recorded: entry.recorded,
        operator: "",
        item: entry.item,
        version: entry.version
      })),
      workflow: p.workflow ? {
        workflowType: p.workflow.workflowType,
        artworkSubtype: p.workflow.artworkSubtype,
        proofSubtype: p.workflow.proofSubtype,
        priority: p.workflow.priority,
        packSize: p.workflow.packSize,
        stageVersion: p.workflow.stageVersion,
        subcategory: p.workflow.subcategory,
        packaging: p.workflow.packaging,
        productCategory: p.workflow.productCategory,
        artworkChannel: p.workflow.artworkChannel,
        subStatus: p.workflow.subStatus,
        referenceCode: p.workflow.referenceCode,
        selectedReviewDepts: p.workflow.selectedReviewDepts,
        historical: p.workflow.historical,
        designFirst: p.workflow.designFirst,
        previousId: p.workflow.previousId,
        ...hasApprovedMasterRoot && p.workflow.attachmentId ? { attachmentId: p.workflow.attachmentId } : {},
        ...hasApprovedMasterRoot && isHttpsUrl(p.workflow.attachmentLink) ? { attachmentLink: p.workflow.attachmentLink } : {}
      } : void 0
    };
  }
  app.get("/api/projects", async (_req, res) => {
    const isGuest = res.locals.user.role === "Guest";
    if (store.kind === "postgres" && isGuest) {
      return res.json({
        user: res.locals.user,
        library: [],
        libraryDemo: true,
        projects: examples(Date.now()).map(sanitizeProjectForGuest),
        logo: false,
        now: Date.now()
      });
    }
    const rawProjects = await store.listProjects();
    res.json({
      user: res.locals.user,
      library: isGuest ? [] : await store.registrations(),
      temporaryStorage: Boolean(
        process.env.VERCEL && !demo && store.kind !== "postgres"
      ),
      libraryDemo: demo && !empty,
      projects: isGuest ? rawProjects.map(sanitizeProjectForGuest) : rawProjects,
      logo: existsSync("dist/qfi.png") || existsSync("public/qfi.png"),
      now: Date.now()
    });
  });
  app.get("/api/files/:id", async (req, res) => {
    if (res.locals.user.role === "Guest") {
      const projects = await store.listProjects();
      if (!isApprovedMasterFileForGuest(projects, req.params.id)) {
        return res.sendStatus(403);
      }
    }
    const file = await store.getFile(req.params.id);
    if (!file) return res.sendStatus(404);
    res.set("X-Content-Type-Options", "nosniff").set("Content-Security-Policy", "sandbox").type(file.mime).send(file.content);
  });
  async function storeFile(tx, id, data, thumb = false) {
    const match = /^data:([a-z]+\/[a-z0-9]+);base64,([\w+/=]+)$/.exec(
      data
    );
    requireValid(
      match && mediaTypes.includes(match[1]) && (!thumb || match[1] === "image/jpeg"),
      "Invalid file type"
    );
    const bytes = Buffer.from(match[2], "base64");
    requireValid(
      bytes.length > 0 && bytes.length <= (thumb ? 1e5 : 5 * 1024 * 1024),
      "Invalid file size"
    );
    await tx.saveFile(id, match[1], bytes);
    return bytes.length;
  }
  const jsonBody = express.json({ limit: "12mb" });
  const parseLargeJson = makeJsonMiddleware(jsonBody);
  app.use("/api/drafts", (req, res, next) => res.locals.user.role === "Marketing" ? next() : res.sendStatus(403));
  app.get("/api/drafts", async (_req, res) => res.json(await store.drafts()));
  app.get("/api/drafts/:id", async (req, res) => {
    const row = await store.draft(req.params.id);
    if (!row) return res.sendStatus(404);
    res.json(row);
  });
  app.delete("/api/drafts/:id", async (req, res) => {
    await store.removeDraft(req.params.id);
    res.sendStatus(204);
  });
  app.post("/api/drafts", parseLargeJson, async (req, res) => {
    const { form, files } = req.body || {};
    if (!form || !["title", "request", "sku", "brand", "workflowType", "company", "supplier"].every((k) => typeof form[k] === "string") || !Array.isArray(form.selectedDepts) || !Array.isArray(form.touched) || !Array.isArray(files) || files.length > 10 || files.some((f) => {
      if (!f || typeof f.name !== "string" || typeof f.data !== "string") return true;
      const match = /^data:([a-z]+\/[a-z0-9]+);base64,([\w+/=]+)$/.exec(f.data);
      return !match || !mediaTypes.includes(match[1]) || Buffer.byteLength(match[2], "base64") > 5 * 1024 * 1024;
    }) || files.reduce((size, f) => size + Buffer.byteLength(f.data.split(",")[1], "base64"), 0) > 8 * 1024 * 1024)
      return res.status(400).json({ error: "Check draft fields and file sizes." });
    const id = randomUUID();
    await store.saveDraft(id, (typeof req.body.title === "string" && req.body.title || form.title || form.sku || form.request || "Untitled").slice(0, 120), { form, files });
    res.json({ id });
  });
  app.delete("/api/projects/:id", async (req, res) => {
    if (res.locals.user.role !== "Marketing") return res.sendStatus(403);
    const targetId = String(req.params.id || "").trim();
    if (!targetId || targetId.length > 128) {
      return res.status(400).json({ error: "Invalid workflow identifier." });
    }
    try {
      const outcome = await store.transaction(async (tx) => {
        const existing = await tx.getProject(targetId);
        if (!existing) return { status: 404, error: "Workflow not found." };
        const allProjects = await tx.listProjects();
        const check = canDeleteProject(existing, allProjects);
        if (!check.ok) {
          return { status: 409, error: check.reason || "Workflow cannot be deleted." };
        }
        const candidateFiles = projectFileIds(existing);
        await tx.deleteProject(existing.id);
        if (candidateFiles.length) {
          const retainedFiles = /* @__PURE__ */ new Set();
          for (const proj of allProjects) {
            if (proj.id === existing.id) continue;
            for (const fId of projectFileIds(proj)) retainedFiles.add(fId);
          }
          for (const fId of candidateFiles) {
            if (!retainedFiles.has(fId)) await tx.deleteFile(fId);
          }
        }
        return { status: 200, id: existing.id };
      });
      if (outcome.status !== 200) {
        return res.status(outcome.status).json({ error: outcome.error });
      }
      return res.json({ ok: true, id: outcome.id });
    } catch (e) {
      if (store.kind === "postgres" && e instanceof Error && "code" in e) {
        return res.status(503).json({ error: "Database write failed. No changes were saved." });
      }
      return res.status(400).json({ error: e instanceof Error ? e.message : "Unable to delete workflow" });
    }
  });
  app.post(
    "/api/projects",
    parseLargeJson,
    async (req, res) => {
      try {
        const saved = await store.transaction(async (tx) => {
          if (req.body?.kind === "assign-code") return assignProduct(tx, req.body.productId, req.body.sku, res.locals.user.name);
          if (req.body?.kind === "register") {
            const samples = demo && !empty ? sampleLibrary(Date.now()) : { records: [], projects: [] };
            const directory = catalog(
              [...samples.records, ...await tx.registrations()],
              [...await tx.listProjects(), ...samples.projects]
            );
            const record = validateRecord(req.body.fields || {}, directory);
            if (record.kind === "product") record.productId = randomUUID();
            await tx.register(record);
            return record;
          }
          const envelope = req.body;
          const batch = envelope.batch;
          if (!batch) return saveOne(envelope);
          requireValid(envelope.kind === "create" && /^BAT-[A-F0-9]{16}$/.test(batch.id) && Array.isArray(batch.rows) && batch.rows.length >= 2 && batch.rows.length <= 25, "Select 2\u201325 SKUs for a batch.");
          const fingerprint = createHash("sha256").update(JSON.stringify(batch.rows)).digest("hex");
          const previous = (await tx.listProjects()).filter((p) => p.workflow?.batchId === batch.id);
          if (previous.length) {
            requireValid(previous.length === batch.rows.length && previous.every((p) => p.workflow?.batchFingerprint === fingerprint), "This batch reference is already in use. Check Spotlight.");
            return previous[0];
          }
          if (envelope.draftId) requireValid(await tx.draft(envelope.draftId), "This draft has already been launched or deleted.");
          const ids = /* @__PURE__ */ new Set();
          const created = [];
          for (const [i, row] of batch.rows.entries()) {
            try {
              requireValid(row?.kind === "create" && !row.id && !row.draftId && !row.batch && row.fields?.category === "Labels" && row.meta && ["artwork", "digital_proof", "cromalin", "cylinder_proof"].includes(row.meta.workflowType || ""), "Invalid SKU entry");
              requireValid(row.fields.brand?.trim() && row.fields.title?.trim() && row.meta.selectedReviewDepts?.length, "Complete the brand, title and review departments");
              requireValid(row.file || row.meta.attachmentLink || row.meta.workflowType === "artwork" && row.meta.designFirst, "Attach a proof or request Design first");
              row.meta.referenceCode = "WF-" + batch.id.slice(4) + "-" + String(i + 1).padStart(2, "0");
              const savedRow = await saveOne(row, batch.id);
              requireValid(savedRow.productId && !ids.has(savedRow.productId), "Duplicate product");
              ids.add(savedRow.productId);
              created.push(savedRow);
            } catch (error) {
              if (error instanceof Error && "code" in error) throw error;
              throw Error("SKU " + (i + 1) + " \xB7 " + (error instanceof Error ? error.message : "Invalid entry"));
            }
          }
          if (envelope.draftId) await tx.removeDraft(envelope.draftId);
          return created[0];
          async function saveOne(c, batchId) {
            const existing = c.id ? await tx.getProject(c.id) : void 0;
            if (c.kind === "create" && c.id) requireValid(existing, "Previous stage unavailable");
            const linked = c.kind === "create" && c.id ? advance(existing, c, res.locals.user.name) : void 0;
            const p = linked?.child ?? apply(existing, c, res.locals.user.name);
            if (c.kind === "decision" && c.file) {
              const gate = current(p.items[c.item ?? 0])?.gates.find((g) => g.owner === c.fields.owner);
              requireValid(gate?.evidence, "Decision attachment missing");
              await storeFile(tx, gate.evidence.id, c.file);
            }
            if (c.kind === "create" && !linked) {
              if (c.draftId) requireValid(await tx.draft(c.draftId), "This draft has already been launched or deleted.");
              requireValid(!c.meta?.sharedFrom, "Select the source artwork in the Library.");
              await bindProduct(tx, p, c);
              if (p.workflow?.previousId && p.workflow.workflowType === "digital_proof") {
                const source = await tx.getProject(p.workflow.previousId);
                requireValid(source, "Source workflow unavailable.");
                const updated = linkSource(p, source, c.fields.artworkVersion);
                if (updated) await tx.saveProject(updated);
              }
              if (batchId && p.workflow) {
                p.workflow.batchId = batchId;
                p.workflow.batchFingerprint = fingerprint;
                p.log.push({ label: "Batch launched \xB7 " + batchId, at: p.registered, recorded: Date.now(), operator: res.locals.user.name });
              }
            }
            if ((c.kind === "upload" || c.kind === "create" || c.kind === "revise") && c.file) {
              const id = c.kind === "upload" || c.kind === "revise" ? current(p.items[c.item ?? 0])?.file : p.workflow?.attachmentId;
              if (!id) throw new Error("Attachment requires a workflow or proof");
              let size = await storeFile(tx, id, c.file);
              if (c.kind === "create") {
                for (const [i, { id: id2 }] of (p.workflow?.additionalAttachments || []).entries()) {
                  size += await storeFile(tx, id2, c.additionalFiles[i].data);
                }
                requireValid(size <= 8 * 1024 * 1024, "Maximum total attachment size is 8 MB");
              }
              if (c.thumb) await storeFile(tx, id + "-thumb", c.thumb, true);
            }
            if (linked) await tx.saveProject(linked.parent);
            await tx.saveProject(p);
            if (c.kind === "create" && !linked && c.draftId) await tx.removeDraft(c.draftId);
            return p;
          }
        });
        res.json(saved);
      } catch (e) {
        if (store.kind === "postgres" && e instanceof Error && "code" in e) {
          if (e.code === "23505") return res.status(409).json({ error: "Itemcode or supplier already exists." });
          return res.status(503).json({ error: "Database write failed. No changes were saved." });
        }
        res.status(400).json({ error: e instanceof Error ? e.message : "Unable to save" });
      }
    }
  );
  app.post(
    "/api/workflow/extract",
    parseSmallJson,
    async (req, res) => {
      const requestText = typeof req.body?.request === "string" ? req.body.request.trim() : "";
      if (!requestText || requestText.length > 12e3) {
        return res.status(400).json({
          error: !requestText ? "Enter or record request details before extracting." : "Request text exceeds the 12,000 character limit."
        });
      }
      const samples = demo && !empty ? sampleLibrary(Date.now()) : { records: [], projects: [] };
      const projects = [...await store.listProjects(), ...samples.projects];
      const directory = catalog(
        [...samples.records, ...await store.registrations()],
        projects
      );
      const hints = {
        companies: [.../* @__PURE__ */ new Set([...collectKnownCompanies(projects), ...directory.products.map((p) => p.company).filter(Boolean)])],
        brands: [.../* @__PURE__ */ new Set([...collectKnownBrands(projects), ...directory.products.map((p) => p.brand).filter(Boolean)])],
        suppliers: [
          .../* @__PURE__ */ new Set([
            ...collectKnownSuppliers(projects),
            ...directory.suppliers.map((s) => s.name)
          ])
        ],
        products: directory.products.filter((p) => p.sku).map((p) => ({
          sku: p.sku,
          title: p.title,
          brand: p.brand,
          company: p.company,
          pack: p.pack,
          category: p.category,
          packaging: p.packaging
        }))
      };
      const result = await extractWorkflowFromRequest(requestText, hints);
      return res.json(result);
    }
  );
  app.use("/api", (_req, res) => res.sendStatus(404));
  return { app, dev, demo, storeKind: store.kind };
}

// server/vercel-entry.ts
var appPromise;
async function getVercelApp() {
  if (!appPromise) {
    const demoFlag = process.env.DEMO_MODE?.trim().toLowerCase();
    const adminPw = process.env.ADMIN_PASSWORD?.trim();
    const mktPw = process.env.MARKETING_PASSWORD?.trim();
    const hasPin = process.env.MARKETING_PIN?.trim() || process.env.ADMIN_PIN?.trim();
    const hasDatabase = Boolean(process.env.ARTFLOW_DATABASE_URL?.trim());
    appPromise = createApp({
      dev: false,
      demo: !hasDatabase && (demoFlag === "1" || demoFlag === "true" || !adminPw && !mktPw && !hasPin),
      empty: process.env.ARTFLOW_EMPTY === "1"
    }).catch((err) => {
      appPromise = void 0;
      throw err;
    });
  }
  const { app } = await appPromise;
  return app;
}
export {
  getVercelApp,
  safeFailure
};
