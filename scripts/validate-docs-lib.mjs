const guaranteeToken = 'guarantee(?:s|d|ing)?';
const certificationToken = 'certif(?:y|ies|ied|ication(?:s)?|ying)';
const officialTargetToken = '(?:ide|plugin|integration|partnership)s?';
const bannedClaims = [
  { family: 'guarantee', pattern: new RegExp(`\\b${guaranteeToken}\\b`, 'i') },
  { family: 'certification', pattern: new RegExp(`\\b${certificationToken}\\b`, 'i') },
  { family: 'official', pattern: new RegExp(`\\b(?:official|first[- ]party)\\s+${officialTargetToken}\\b`, 'i') },
  { family: 'secure-complete', pattern: /\b(?:secure|safe)\s+and\s+(?:complete|comprehensive)\b/i },
  { family: 'comprehensive', pattern: /\bcomprehensive\s+(?:security|discovery|coverage)\b/i },
];

// Only a negation in the same grammatical clause can exempt a claim. A
// negation in an earlier clause (for example, before “but”) is deliberately
// not considered. This is intentionally conservative: uncertain wording is
// rejected so public copy cannot silently acquire a guarantee claim.
const clauseBoundary = /\b(?:but|however|yet|although|though|while|whereas|instead)\b|[;:]/gi;

function clausePrefix(sentence, index) {
  let start = 0;
  for (const boundary of sentence.matchAll(clauseBoundary)) {
    if ((boundary.index ?? 0) >= index) break;
    start = (boundary.index ?? 0) + boundary[0].length;
  }
  return sentence.slice(start, index);
}

function directlyNegated(family, prefix) {
  const value = prefix.trim();
  // The claim token itself follows this conjunction, so it is not present in
  // `value` yet. Treat it as a new positive clause instead of inheriting an
  // earlier unrelated “does not”.
  if (/\b(?:and|but|however|yet)\s*$/i.test(value)) return false;
  if (new RegExp(`\\b(?:and|but|however|yet)\\s+(?:${guaranteeToken}|${certificationToken}|secure|safe|comprehensive|is|are|has|provide|offer)\\b`, 'i').test(value)) return false;
  if (family === 'official') {
    return /\b(?:no|not|without)\s*$/i.test(value)
      || new RegExp(`\\b(?:is|are)\\s+not\\s+(?:an?\\s+)?(?:official|first[- ]party)\\s*$`, 'i').test(value)
      || /\b(?:does|do|did)\s+not\s+(?:have|claim|provide|offer|imply)\s*$/i.test(value);
  }
  if (/\b(?:does|do|did)\s+not\b|\b(?:doesn't|don't|never)\b/i.test(value)) return true;
  if (family === 'certification' && /\b(?:is|are)\s+not\s+(?:an?\s+)?$/i.test(value)) return true;
  if (family === 'certification' && /\bnot\s+an?\b/i.test(value)) {
    return !new RegExp(`\\b(?:and|but|however)\\s+(?:is|are|has|${guaranteeToken}|${certificationToken})`, 'i').test(value);
  }
  return /\b(?:is|are)\s+not\s+(?:an?\s+)?(?:a\s+)?$/i.test(value) && family === 'certification';
}

export function assertClaimsBounded(text, label = 'document') {
  const normalized = String(text).replace(/\s+/g, ' ');
  const sentences = normalized.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    for (const { family, pattern } of bannedClaims) {
      const globalPattern = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
      for (const match of sentence.matchAll(globalPattern)) {
        if (!directlyNegated(family, clausePrefix(sentence, match.index ?? 0))) throw new Error(`unsupported categorical claim in ${label}`);
      }
    }
  }
}
