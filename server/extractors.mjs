// Medical NLP & Structured Clinical Metadata Extractor for Clio
// Converts raw open-access XML/JATS/Solr/JSON abstracts into structured PICO,
// forest-plot effect metrics (HR/OR/RR/AUC + 95% CI), study rigor badges, and specialties.

const ENTITY_MAP = {
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&ndash;': '–',
  '&mdash;': '—',
  '&minus;': '−',
  '&plusmn;': '±',
  '&times;': '×',
  '&le;': '≤',
  '&ge;': '≥',
  '&alpha;': 'α',
  '&beta;': 'β',
  '&gamma;': 'γ',
  '&mu;': 'μ',
}

export function cleanText(raw) {
  if (!raw || typeof raw !== 'string') return ''
  let s = raw
  // First pass decode common named & numeric entities (some APIs double-encode tags like &lt;i&gt;)
  for (let pass = 0; pass < 2; pass++) {
    s = s.replace(/&[a-zA-Z]+;|&#x?[0-9a-fA-F]+;/g, (match) => {
      const lower = match.toLowerCase()
      if (ENTITY_MAP[lower]) return ENTITY_MAP[lower]
      if (lower.startsWith('&#x')) {
        const code = parseInt(lower.slice(3, -1), 16)
        return Number.isFinite(code) ? String.fromCodePoint(code) : match
      }
      if (lower.startsWith('&#')) {
        const code = parseInt(lower.slice(2, -1), 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : match
      }
      return match
    })
  }
  // Insert space around block/heading tags before stripping
  s = s.replace(/<\/(p|sec|title|h[1-6]|div|li|tr)>/gi, ' ')
  s = s.replace(/<[^>]+>/g, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  return s
}

export function normalizeDoi(rawDoi) {
  if (!rawDoi || typeof rawDoi !== 'string') return undefined
  const cleaned = rawDoi
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim()
    .toLowerCase()
  return cleaned.includes('10.') ? cleaned : undefined
}

export function parseStructuredAbstract(rawText, existingSections = []) {
  if (Array.isArray(existingSections) && existingSections.length > 0) {
    return existingSections
      .map((sec) => ({
        label: cleanText(sec.label || 'Section'),
        text: cleanText(sec.text || ''),
      }))
      .filter((sec) => sec.text.length > 10)
  }

  if (!rawText) return []

  // Check for JATS / HTML heading tags like <h4>Background</h4> or <jats:title>Methods</jats:title>
  const tagPattern = /<(?:jats:title|title|h[2-5]|strong|b)>([^<]{2,48})<\/(?:jats:title|title|h[2-5]|strong|b)>\s*:?\s*/gi
  const tagMatches = [...rawText.matchAll(tagPattern)]
  if (tagMatches.length >= 2) {
    const sections = []
    for (let i = 0; i < tagMatches.length; i++) {
      const label = cleanText(tagMatches[i][1]).replace(/:$/, '')
      const start = tagMatches[i].index + tagMatches[i][0].length
      const end = i + 1 < tagMatches.length ? tagMatches[i + 1].index : rawText.length
      const text = cleanText(rawText.slice(start, end))
      if (label && text.length > 12) {
        sections.push({ label, text })
      }
    }
    if (sections.length >= 2) return sections
  }

  const cleaned = cleanText(rawText)
  // Check for inline uppercase/titlecase headers e.g. "BACKGROUND: ... METHODS: ... RESULTS: ... CONCLUSIONS: ..."
  const headerRegex =
    /\b(BACKGROUND AND OBJECTIVES|BACKGROUND|IMPORTANCE|OBJECTIVES?|PURPOSE|AIMS?|DESIGN, SETTING, AND PARTICIPANTS|METHODS AND FINDINGS|PATIENTS AND METHODS|MATERIALS AND METHODS|METHODS|STUDY DESIGN|SETTING|PARTICIPANTS|INTERVENTIONS?|EXPOSURES?|MAIN OUTCOMES? AND MEASURES?|PRIMARY OUTCOMES?|OUTCOMES?|RESULTS|FINDINGS|CONCLUSIONS AND RELEVANCE|CONCLUSIONS?|INTERPRETATION)\s*:\s*/gi
  const matches = [...cleaned.matchAll(headerRegex)]
  if (matches.length >= 2) {
    const sections = []
    for (let i = 0; i < matches.length; i++) {
      const rawLabel = matches[i][1]
      const label = rawLabel
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase())
      const start = matches[i].index + matches[i][0].length
      const end = i + 1 < matches.length ? matches[i + 1].index : cleaned.length
      const text = cleaned.slice(start, end).trim()
      if (text.length > 12) {
        sections.push({ label, text })
      }
    }
    if (sections.length >= 2) return sections
  }

  return []
}

function clipSentence(str, maxLen = 155) {
  const s = cleanText(str)
  if (!s) return ''
  if (s.length <= maxLen) return s
  const cut = s.slice(0, maxLen)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:\s]+$/, '')}…`
}

function splitSentences(text) {
  if (!text) return []
  // Avoid splitting on decimals (0.80), p < 0.001, Dr., vs., et al., Fig.
  return text
    .replace(/\b(vs|et al|ca|approx|fig|dr|no)\./gi, '$1__DOT__')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((s) => s.replace(/__DOT__/g, '.').trim())
    .filter((s) => s.length > 18)
}

export function extractPico(title, abstractText, structuredSections = []) {
  const cleanedAbstract = cleanText(abstractText)
  const sentences = splitSentences(cleanedAbstract)

  const findSec = (re) => structuredSections.find((s) => re.test(s.label))?.text || ''

  const methodsSec = findSec(/participant|patient|method|design|setting/i)
  const intervSec = findSec(/intervention|exposure|treatment/i)
  const resultsSec = findSec(/result|finding|outcome/i)
  const conclSec = findSec(/conclusion|interpretation|relevance/i)

  const popSent =
    splitSentences(methodsSec).find((s) =>
      /\b(patients?|adults?|participants?|children|women|men|individuals|cohort|enrolled|aged|trials?|studies)\b/i.test(s),
    ) ||
    sentences.find((s) =>
      /\b(patients?|adults?|participants?|children|cohort|enrolled|eligible|diagnosed|hospitalized|trials?)\b/i.test(s),
    ) ||
    sentences[0] ||
    title

  const intSent =
    splitSentences(intervSec)[0] ||
    splitSentences(methodsSec).find((s) =>
      /\b(assigned|randomized|received|treated|administered|underwent|intervention|exposure|therapy|dose|mg\b|screening|assay)\b/i.test(
        s,
      ),
    ) ||
    sentences.find((s) =>
      /\b(assigned|randomized|received|treated|administered|underwent|evaluated|assessed|investigated)\b/i.test(s),
    ) ||
    sentences[1] ||
    title

  const compSent =
    sentences.find((s) =>
      /\b(versus|vs\.?|compared with|compared to|placebo|standard[- ]of[- ]care|usual care|control group|conventional)\b/i.test(
        s,
      ),
    ) ||
    (methodsSec
      ? splitSentences(methodsSec).find((s) => /\b(control|placebo|standard|comparator|baseline)\b/i.test(s))
      : '') ||
    'Standard clinical care, matched comparator, or baseline reference cohort'

  const outSent =
    splitSentences(resultsSec).find((s) =>
      /\b(HR|OR|RR|CI|p\s*[<=>]|%|reduced|increased|improved|associated|mortality|survival|primary|outcome)\b/i.test(s),
    ) ||
    splitSentences(conclSec)[0] ||
    sentences.find((s) =>
      /\b(HR|OR|RR|95%\s*CI|p\s*[<=>]|significantly|associated with|reduction|demonstrated|conclude)\b/i.test(s),
    ) ||
    sentences[sentences.length - 1] ||
    cleanedAbstract

  return {
    population: clipSentence(popSent, 145),
    intervention: clipSentence(intSent, 145),
    comparison: clipSentence(compSent, 145),
    outcome: clipSentence(outSent, 155),
  }
}

export function buildTldr(title, abstractText, structuredSections = [], pico = null) {
  const concl = structuredSections.find((s) => /conclusion|interpretation|relevance/i.test(s.label))?.text
  if (concl) {
    const first = splitSentences(concl)[0]
    if (first && first.length >= 35) return clipSentence(first, 210)
  }
  const sentences = splitSentences(cleanText(abstractText))
  if (sentences.length > 0) {
    const best =
      sentences.find((s) =>
        /\b(demonstrat|showed|reduced|improved|associated with|superior|non-inferior|conclude|findings suggest)\b/i.test(
          s,
        ),
      ) || sentences[sentences.length - 1]
    if (best) return clipSentence(best, 210)
  }
  if (pico?.outcome) return clipSentence(pico.outcome, 210)
  return clipSentence(title, 210)
}

function ratioToForestScale(val) {
  // Log scale centered at 1.0 -> 50. Range roughly [0.25 .. 4.0] -> [6 .. 94]
  const clamped = Math.max(0.22, Math.min(4.5, val))
  const logVal = Math.log(clamped) / Math.log(4.0) // -1..+1
  return Math.max(5, Math.min(95, Math.round(50 + logVal * 42)))
}

function inferMetricLabel(contextBefore, idx) {
  const cleaned = contextBefore
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(-6)
    .join(' ')
  const patterns = [
    [/all[- ]cause mortality|overall mortality|death/i, 'Mortality'],
    [/cardiovascular|mace|myocardial|stroke|heart failure/i, 'CV Outcome'],
    [/progression[- ]free|pfs|recurrence[- ]free|rfs|disease[- ]free/i, 'Progression-Free'],
    [/overall survival|\bos\b/i, 'Overall Survival'],
    [/hospitalization|readmission|admission/i, 'Hospitalization'],
    [/adverse|toxicity|bleeding|safety|complication/i, 'Safety / AE'],
    [/remission|response|cure|recovery/i, 'Clinical Response'],
    [/infection|sepsis|incidence|detection/i, 'Incidence Rate'],
    [/primary (?:end ?point|outcome)/i, 'Primary Endpoint'],
  ]
  for (const [re, label] of patterns) {
    if (re.test(cleaned)) return label
  }
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'was', 'were', 'had', 'in', 'of', 'to', 'a', 'an', 'at', 'by', 'or', 'vs', 'versus', 'than', 'from', 'that', 'showed', 'observed',
  ])
  const meaningful = cleaned
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stopWords.has(w.toLowerCase()) && !/^\d+$/.test(w))
    .slice(-2)
  if (meaningful.length >= 1) {
    const titleCased = meaningful
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ')
    if (titleCased.length >= 4 && titleCased.length <= 20) return titleCased
  }
  return idx === 0 ? 'Primary Effect' : `Endpoint ${idx + 1}`
}

export function extractVisualMetrics(abstractText) {
  const text = cleanText(abstractText)
  if (!text) return []

  const metrics = []
  const seenValues = new Set()

  // 1) Ratio estimators: HR, aHR, OR, aOR, RR, aRR, IRR, hazard ratio, odds ratio, risk ratio, relative risk
  const ratioRegex =
    /\b(a?HR|a?OR|a?RR|IRR|SHR|hazard ratio|odds ratio|relative risk|risk ratio)\b[^0-9]{0,18}([0-9]+\.[0-9]{1,3})(?:[^.]{0,55}?(?:95%\s*CI|CI)[^0-9]{0,10}([0-9]+\.[0-9]{1,3})\s*(?:to|[-–—−,;])\s*([0-9]+\.[0-9]{1,3}))?(?:[^.]{0,45}?\b(p\s*[<=>≤]\s*0?\.[0-9]{1,4}))?/gi

  for (const m of text.matchAll(ratioRegex)) {
    if (metrics.length >= 3) break
    const rawType = m[1].toUpperCase()
    const typeCode =
      rawType.includes('HAZARD') ? 'HR' :
      rawType.includes('ODDS') ? 'OR' :
      rawType.includes('RISK') || rawType.includes('RELATIVE') ? 'RR' :
      rawType.replace(/^A/, '')
    const point = parseFloat(m[2])
    if (!Number.isFinite(point) || point <= 0.03 || point > 25) continue

    const key = `${typeCode}-${point.toFixed(2)}`
    if (seenValues.has(key)) continue
    seenValues.add(key)

    const low = m[3] ? parseFloat(m[3]) : point * 0.82
    const high = m[4] ? parseFloat(m[4]) : point * 1.22
    const pVal = m[5] ? m[5].replace(/\s+/g, ' ').replace(/^P/i, 'p') : undefined

    const effectPosition = ratioToForestScale(point)
    const ciLow = Math.min(effectPosition - 3, ratioToForestScale(Math.min(low, point)))
    const ciHigh = Math.max(effectPosition + 3, ratioToForestScale(Math.max(high, point)))

    const contextBefore = text.slice(Math.max(0, m.index - 65), m.index)
    const statisticallySig = (high < 1.0 && point < 1.0) || (low > 1.0 && point > 1.0)
    const favorsTreatment = point <= 1.0 ? true : statisticallySig && /response|survival|cure|detection|remission/i.test(contextBefore)

    metrics.push({
      label: inferMetricLabel(contextBefore, metrics.length),
      value: `${typeCode} ${point.toFixed(2)}`,
      effectPosition,
      ciLow: Math.max(4, ciLow),
      ciHigh: Math.min(96, ciHigh),
      favorsTreatment,
      pValue: pVal,
    })
  }

  // 2) Diagnostic AUC / C-statistic if fewer than 2 metrics found
  if (metrics.length < 2) {
    const aucRegex =
      /\b(AUROC|AUC|C-statistic|c-index)\b[^0-9]{0,20}(0\.[5-9][0-9]{1,2})(?:[^.]{0,45}?(?:95%\s*CI|CI)[^0-9]{0,10}(0\.[5-9][0-9]{1,2})\s*(?:to|[-–—−,])\s*(0\.[5-9][0-9]{1,2}|1\.00))?/gi
    for (const m of text.matchAll(aucRegex)) {
      if (metrics.length >= 3) break
      const auc = parseFloat(m[2])
      if (!Number.isFinite(auc) || auc < 0.5 || auc > 1.0) continue
      const key = `AUC-${auc.toFixed(2)}`
      if (seenValues.has(key)) continue
      seenValues.add(key)

      // Map AUC 0.50 -> 50 (null), 1.00 -> 12 (strong left favors model)
      const toPos = (v) => Math.max(8, Math.min(55, Math.round(50 - (v - 0.5) * 76)))
      const pos = toPos(auc)
      const lo = m[4] ? toPos(parseFloat(m[4])) : Math.max(6, pos - 6)
      const hi = m[3] ? toPos(parseFloat(m[3])) : Math.min(54, pos + 6)
      metrics.push({
        label: 'Diagnostic AUC',
        value: `AUC ${auc.toFixed(2)}`,
        effectPosition: pos,
        ciLow: Math.min(lo, pos - 3),
        ciHigh: Math.max(hi, pos + 3),
        favorsTreatment: auc >= 0.7,
      })
    }
  }

  return metrics
}

export function extractSampleSize(text) {
  const cleaned = cleanText(text)
  if (!cleaned) return { sampleSize: undefined, sampleN: 0 }

  // Match explicit n = 12,345 or N=1234
  const explicit = cleaned.match(/\b[nN]\s*=\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{2,7})\b/)
  if (explicit) {
    const num = parseInt(explicit[1].replace(/,/g, ''), 10)
    if (num >= 12 && num <= 50_000_000) {
      return { sampleSize: `n = ${num.toLocaleString('en-US')}`, sampleN: num }
    }
  }

  // Match "17,604 patients/participants/adults/individuals/children/cases"
  const cohort = cleaned.match(
    /\b([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{2,6})\s+(?:patients|participants|adults|individuals|children|infants|women|men|subjects|cases|hospitalizations)\b/i,
  )
  if (cohort) {
    const num = parseInt(cohort[1].replace(/,/g, ''), 10)
    if (num >= 15 && num <= 50_000_000 && !(num >= 1990 && num <= 2030)) {
      return { sampleSize: `n = ${num.toLocaleString('en-US')}`, sampleN: num }
    }
  }

  return { sampleSize: undefined, sampleN: 0 }
}

export function inferSpecialty(title = '', abstractText = '', subjects = []) {
  const hay = `${title} ${subjects.join(' ')} ${abstractText}`.toLowerCase()
  const rules = [
    ['Cardiology', /\b(cardiac|cardiovascular|myocardial|heart failure|atrial fibrillation|coronary|hypertension|arrhythmia|aortic|atherosclero|ecg|mace|ventricular|statin)\b/],
    ['Neurology', /\b(stroke|ischemic|thrombectomy|alzheimer|dementia|parkinson|epilepsy|seizure|multiple sclerosis|neurolog|brain|cerebral|migraine|cognitive|glioblastoma|amyloid)\b/],
    ['Oncology', /\b(cancer|carcinoma|tumor|tumour|oncolog|chemotherapy|immunotherapy|metastatic|melanoma|leukemia|lymphoma|colorectal|breast cancer|lung cancer|ctdna|sarcoma|neoplasm)\b/],
    ['Infectious Disease', /\b(infection|infectious|antibiotic|antimicrobial|sepsis|pneumonia|viral|virus|hiv|tuberculosis|malaria|sars-cov|covid|vaccine|bacteremia|pathogen|fungal)\b/],
    ['Endocrinology', /\b(diabetes|glycemic|insulin|obesity|semaglutide|glp-1|tirzepatide|thyroid|metabolic|endocrine|bmi|lipid|adipose|hba1c)\b/],
    ['Pulmonology', /\b(pulmonary|respiratory|asthma|copd|ventilation|ards|lung|bronchial|hypoxemia|fibrosis|sleep apnea)\b/],
    ['Nephrology', /\b(renal|kidney|dialysis|ckd|nephro|glomerular|creatinine|albuminuria)\b/],
    ['Gastroenterology', /\b(hepatic|liver|cirrhosis|gastro|inflammatory bowel|crohn|colitis|microbiome|pancreati|endoscop)\b/],
    ['Psychiatry', /\b(depression|depressive|psychiatric|schizophrenia|bipolar|anxiety|suicide|mental health|ptsd|psychosis)\b/],
    ['Pediatrics', /\b(pediatric|paediatric|neonatal|neonate|infant|childhood|adolescent)\b/],
  ]

  for (const [spec, regex] of rules) {
    if (regex.test(hay)) return spec
  }
  return 'Internal Medicine'
}

export function inferEvidenceLevel(title = '', abstractText = '', pubTypes = [], isPreprint = false) {
  if (isPreprint) return 'Preprint'
  const typesStr = pubTypes.join(' ').toLowerCase()
  const hay = `${title} ${typesStr} ${abstractText.slice(0, 600)}`.toLowerCase()

  if (/\bphase\s*(iii|3)\b/.test(hay)) return 'Phase III Trial'
  if (/\bmeta-analysis\b|\bnetwork meta-analysis\b|\bpooled analysis\b/.test(hay)) return 'Meta-Analysis'
  if (/\bdouble-blind\b|\brandomized controlled trial\b|\brandomised controlled trial\b|\brandomized trial\b|\brandomised trial\b/.test(hay)) {
    return 'Double-Blind RCT'
  }
  if (/\bsystematic review\b/.test(hay)) return 'Systematic Review'
  if (/\bprospective cohort\b|\blongitudinal cohort\b|\bcohort study\b|\bprospective study\b/.test(hay)) {
    return 'Prospective Cohort'
  }
  if (/\bpreprint\b|\bmedrxiv\b|\bbiorxiv\b/.test(hay)) return 'Preprint'
  return 'Clinical Study'
}

export function estimateReadMinutes(abstractText = '', hasMetrics = false) {
  const words = cleanText(abstractText).split(/\s+/).filter(Boolean).length
  return Math.max(2, Math.min(7, Math.round(words / 95) + (hasMetrics ? 1 : 0)))
}
