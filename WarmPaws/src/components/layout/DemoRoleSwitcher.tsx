import { NavLink } from 'react-router-dom'

const VIEWS = [
  { to: '/citizen', label: 'Rescue' },
  { to: '/volunteer', label: 'Shelter' },
  { to: '/protect', label: 'Protect' },
  { to: '/admin', label: 'Predict' },
] as const

interface DemoRoleSwitcherProps {
  onNavigate?: () => void
  orientation?: 'row' | 'column'
}

export default function DemoRoleSwitcher({
  onNavigate,
  orientation = 'row',
}: DemoRoleSwitcherProps) {
  return (
    <nav aria-label="WarmPaws sections">
      <ul
        className={[
          'm-0 flex list-none p-0',
          orientation === 'column' ? 'flex-col gap-1.5' : 'flex-wrap items-center gap-1',
        ].join(' ')}
      >
        {VIEWS.map((view) => (
          <li key={view.to}>
            <NavLink
              to={view.to}
              onClick={onNavigate}
              className={({ isActive }) =>
                [
                  'block rounded-full px-4 py-2 text-sm font-medium no-underline transition-colors',
                  orientation === 'row' ? 'md:py-1.5 md:text-[13px]' : '',
                  isActive
                    ? 'bg-forest-800 text-ivory-50'
                    : 'bg-transparent text-charcoal-700 hover:bg-ivory-200 hover:text-charcoal-900',
                ].join(' ')
              }
            >
              {view.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
