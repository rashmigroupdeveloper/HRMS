// Shared by the organization page and workspace search. (Salary components and structures moved to the Salaries page -
// 2026-12-19; their old addresses go on there.)
export function organizationTabs(masters: boolean, heads: boolean): [string, string][] {
  const tabs: [string, string][] = []
  if (masters) tabs.push(['companies', 'Companies'])
  if (heads) tabs.push(['department-heads', 'Department heads'])
  if (masters) tabs.push(
    ['plants', 'Plants'], ['departments', 'Departments'], ['cost-centres', 'Cost centres'],
    ['work-locations', 'Work locations'], ['regions', 'Regions'], ['designations', 'Designations'],
    ['positions', 'Positions'], ['grades', 'Grades'],
  )
  return tabs
}
