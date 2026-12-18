import { NavLink } from 'react-router-dom'

const ROLES = [
  { to: '/citizen', label: 'Citizen' },
  { to: '/volunteer', label: 'Volunteer' },
  { to: '/admin', label: 'Admin / NGO' },
] as const

// Demo-only navigation between role views. This is NOT authentication.
export default function DemoRoleSwitcher() {
  return (
    <nav aria-label="Demo role switcher" className="flex flex-col gap-1">
      <span className="text-xs font-medium uppercase tracking-wide text-paw-900">
        Demo role (no login yet)
      </span>
      <ul className="m-0 flex list-none gap-1 p-0">
        {ROLES.map((role) => (
          <li key={role.to}>
            <NavLink
              to={role.to}
              className={({ isActive }) =>
                [
                  'inline-block rounded-md px-3 py-1.5 text-sm font-medium no-underline',
                  isActive
                    ? 'bg-paw-700 text-white'
                    : 'bg-white text-paw-900 ring-1 ring-paw-200 hover:bg-paw-100',
                ].join(' ')
              }
            >
              {role.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
