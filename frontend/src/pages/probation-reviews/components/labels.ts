// The manager's ratings of a training / probation cycle (the user, 2026-12-13: 1-10 on the standard criteria). The same
// order and labels as the backend's CRITERIA (probation-reviews.service.ts) - change both together.
export const CRITERIA = [
  { key: 'JOB_KNOWLEDGE', label: 'Job knowledge', hint: 'Understands the work of the role, its tools, processes and standards.' },
  { key: 'QUALITY_OF_WORK', label: 'Quality of work', hint: 'Accurate, thorough and neat work with few mistakes or rework.' },
  { key: 'PRODUCTIVITY', label: 'Productivity', hint: 'Gets the expected amount of work done on time.' },
  { key: 'LEARNING_ABILITY', label: 'Learning ability', hint: 'Picks up new tasks, skills and feedback quickly - key for a trainee.' },
  { key: 'INITIATIVE', label: 'Initiative', hint: 'Acts without being told, solves problems, suggests improvements.' },
  { key: 'TEAMWORK', label: 'Teamwork', hint: 'Cooperates with colleagues and other departments, shares information and helps.' },
  { key: 'COMMUNICATION', label: 'Communication', hint: 'Clear in speaking and writing, keeps the manager and team informed.' },
  { key: 'DEPENDABILITY', label: 'Dependability', hint: 'Meets commitments and deadlines, can be relied on with little supervision.' },
  { key: 'ATTENDANCE_PUNCTUALITY', label: 'Attendance & punctuality', hint: 'Present and on time; leave planned and informed in advance.' },
  { key: 'CONDUCT_SAFETY', label: 'Conduct, discipline & safety', hint: 'Follows company rules, safety practices and a professional manner.' },
] as const
export type CriterionKey = (typeof CRITERIA)[number]['key']
// what the scores mean (shown behind the (i) of the ratings)
export const SCALE = '1-3 below expectations · 4-5 needs improvement · 6-7 meets expectations · 8-9 exceeds expectations · 10 outstanding'
