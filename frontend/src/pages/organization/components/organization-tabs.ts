// Shared by the organization page and workspace search.
export function organizationTabs(masters: boolean, heads: boolean): [string, string][] {
  const tabs: [string, string][] = []
  if (masters) tabs.push(['companies', 'Companies'])
  if (heads) tabs.push(['department-heads', 'Department heads'])
  if (masters) tabs.push(
    ['plants', 'Plants'], ['departments', 'Departments'], ['cost-centres', 'Cost centres'],
    ['work-locations', 'Work locations'], ['regions', 'Regions'], ['designations', 'Designations'],
    ['positions', 'Positions'], ['grades', 'Grades'], ['salary-components', 'Salary components'],
    ['salary-structures', 'Salary structures'],
  )
  return tabs
}
