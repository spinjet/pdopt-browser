import {
  allowedStates,
  binLabel,
  evidenceLabel,
  type EvidenceValue,
  type Project,
  type Variable,
} from "./domain";

function remapEvidence(
  previous: Variable,
  next: Variable,
  evidence: EvidenceValue,
): EvidenceValue | undefined {
  if (typeof evidence === "object" && evidence.kind === "threshold") {
    try {
      allowedStates(next, evidence);
      return evidence;
    } catch {
      return undefined;
    }
  }
  if (previous.representation !== next.representation) return;
  const stateKey = (v: Variable, index: number) =>
    v.binning ? binLabel(v, index, String) : v.states[index];
  const indices = new Map(next.states.map((_, i) => [stateKey(next, i), i]));
  const original = typeof evidence === "number" ? [evidence] : evidence.states;
  const mapped = original.map((i) => indices.get(stateKey(previous, i)));
  if (mapped.some((i) => i === undefined)) return;
  return typeof evidence === "number"
    ? mapped[0]!
    : { kind: "states", states: mapped as number[] };
}

export function refitQueryEvidence(
  project: Project,
  previous: Variable,
  next: Variable,
) {
  for (const query of project.queryGroups) {
    const evidence = query.evidence ?? query.savedEvidence;
    const assignment = evidence?.[previous.id];
    if (assignment === undefined || !evidence) continue;
    const mapped = remapEvidence(previous, next, assignment);
    if (mapped !== undefined) evidence[previous.id] = mapped;
    else {
      query.evidenceReview ??= {};
      query.evidenceReview[previous.id] = evidenceLabel(previous, assignment);
      delete evidence[previous.id];
    }
  }
  const legacy = project.evidence[previous.id];
  if (legacy !== undefined) {
    const mapped = remapEvidence(previous, next, legacy);
    if (mapped === undefined) delete project.evidence[previous.id];
    else project.evidence[previous.id] = mapped;
  }
}
