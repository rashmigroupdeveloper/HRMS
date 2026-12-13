// Shared by the organisation board (Workforce) and its skeleton. Change both together.
export const BOARD_TITLE = 'Workforce'
export const BOARD_CAPTION = 'Compare companies or open one to explore its departments.'
export const DEPARTMENT_CAPTION = 'Headcount within your authorized departments.'
export const DRILL_CAPTION = 'Company headcount by department. Open a department for its plant assignments.'
export const COUNT_NOTE = 'Working now includes active employees and people on notice. Payroll counts follow the employees saved in each run.'
export const SUMMARY_LABEL = 'Working now'
export const SPLIT_LABEL = 'Split by'
export const COMPOSITION_TITLE = 'Composition'
export const MONTH_LABEL = 'This month'
// the five figures at the top of the board
export const STAT_LABELS = { working: SUMMARY_LABEL, active: 'Active', notice: 'On notice', joined: 'Joined', left: 'Left' } as const
export const VIEWS = [
  { key: 'overview', label: 'Cards' },
  { key: 'table', label: 'Table' },
] as const
export type BoardView = (typeof VIEWS)[number]['key']
export const GROUPING_LABEL = 'Group by'
export const GROUPINGS = [
  { key: 'department', label: 'Department' },
  { key: 'plant', label: 'Plant' },
] as const
export type Grouping = (typeof GROUPINGS)[number]['key']
export const SORT_LABEL = 'Sort by'
export const SORTS = [
  { key: 'people', label: 'Most people' },
  { key: 'name', label: 'Name A-Z' },
  { key: 'notice', label: 'Most on notice' },
  { key: 'joined', label: 'Most joined' },
  { key: 'left', label: 'Most left' },
] as const
export type Sort = (typeof SORTS)[number]['key']
export const COLUMNS = { companies: 'Company', departments: 'Department', plants: 'Plant', people: 'People' } as const
// the list is searched once it has more rows than this
export const SEARCH_FROM = 6
// a company / department row: name, people, the split bar, the arrow (two lines on a phone). The padding is the caller's.
export const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 md:grid-cols-[minmax(0,1.3fr)_5.5rem_minmax(0,2fr)_1rem] md:gap-x-6'
export const ROW_PAD = 'px-4 sm:px-5'
// a figure tile of the summary
export const TILE = 'crextio-glass-card flex min-w-0 flex-col justify-between gap-3 p-4 sm:p-5'
export const CLASS_GROUPS = [
  { key: 'employmentType', label: 'Employment' },
  { key: 'workforceCategory', label: 'Workforce' },
  { key: 'joiningType', label: 'Joining' },
  { key: 'salesClassification', label: 'Sales classification' },
] as const
// the extra groups the server adds (`breakdowns`), as the skeleton draws them - change together with breakdownsOf in
// backend/src/modules/employees/organisation/organisation.service.ts
export const BREAKDOWN_LABELS = { gender: 'Gender', ageBand: 'Age band', tenure: 'Tenure', grade: 'Grade', designation: 'Designation' } as const
// the groups a role's board will have: gender and age band need Employee · Personal details View
export const breakdownsFor = (personal: boolean) =>
  (personal ? ['gender', 'ageBand', 'tenure', 'grade', 'designation'] : ['tenure', 'grade', 'designation']) as readonly (keyof typeof BREAKDOWN_LABELS)[]
// the composition card's chips on a compact board (the home page): the first few groups
export const COMPACT_GROUPS = 3
// the headings of the Workforce page's filter bar (WorkforceFilters)
export const FILTER_LABELS = { whose: 'Whose people', basis: 'Reporting basis', show: 'Show by', sales: 'Sales classification' } as const
