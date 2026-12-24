import { MedicalPaper } from '../types/paper'

const ALL_PLATES = [
  '/assets/plates/plate-clinical.jpg',
  '/assets/plates/plate-cardiology.jpg',
  '/assets/plates/plate-neurology.jpg',
  '/assets/plates/plate-oncology.jpg',
  '/assets/plates/plate-endocrinology.jpg',
  '/assets/plates/plate-infectious.jpg',
  '/assets/plates/plate-pulmonology.jpg',
  '/assets/plates/plate-nephrology.jpg',
]

function hashId(str = ''): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

export function resolvePaperImage(paper: MedicalPaper): {
  primary: string
  fallback: string
} {
  const hay = `${paper.title} ${paper.specialty} ${paper.abstract}`.toLowerCase()
  let plate = ''

  if (
    /\b(lung|pulmon|respirat|asthma|copd|bronch|bronquit|ventilat|pneumonia|airway|thorac|oxygen)\b/.test(
      hay,
    )
  ) {
    plate = '/assets/plates/plate-pulmonology.jpg'
  } else if (
    /\b(diabetes|obesity|semaglutide|glp-1|tirzepatide|insulin|metabolic|thyroid|endocrin|bmi|cortisol|acth|hormon|glucose|lipid)\b/.test(
      hay,
    )
  ) {
    plate = '/assets/plates/plate-endocrinology.jpg'
  } else if (
    /\b(cardiac|cardiovascular|heart|myocardial|coronary|atrial|ecg|aortic|mace|arrhythmia|hypertens|vascular|arter|blood pressure)\b/.test(
      hay,
    )
  ) {
    plate = '/assets/plates/plate-cardiology.jpg'
  } else if (
    /\b(stroke|thrombectomy|brain|neuro|alzheimer|dementia|parkinson|epilep|psychiatric|depress|schizophren|cognit|migraine|headache|spinal|mental|sleep|anxiety)\b/.test(
      hay,
    )
  ) {
    plate = '/assets/plates/plate-neurology.jpg'
  } else if (
    /\b(cancer|tumor|tumour|oncol|carcinoma|chemotherap|immunotherap|ctdna|leukemia|lymphoma|colorectal|melanoma|dna|gene|genom|proteom|cell|blood component|hematol)\b/.test(
      hay,
    )
  ) {
    plate = '/assets/plates/plate-oncology.jpg'
  } else if (
    /\b(infect|antibiotic|beta-lactam|sepsis|viral|virus|vaccine|hiv|malaria|tuberculosis|bacter|antimicrobial|pathogen|immune|autoimmun|inflammat)\b/.test(
      hay,
    )
  ) {
    plate = '/assets/plates/plate-infectious.jpg'
  } else if (
    /\b(renal|kidney|nephro|dialysis|glomerul|hepatic|liver|gastro|gut|urolog)\b/.test(hay)
  ) {
    plate = '/assets/plates/plate-nephrology.jpg'
  } else {
    plate = ALL_PLATES[hashId(paper.id || paper.title) % ALL_PLATES.length]
  }

  const fallback = paper.fallbackImageUrl || plate
  const primary = paper.imageUrl || fallback
  return { primary, fallback }
}
