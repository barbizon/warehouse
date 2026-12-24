import { imageSrc } from '../api'
import type { User } from '../types'

export const initialsOf = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()

/** The user's profile photo, or their initials when there is none. */
export function Avatar({ user }: { user: User }) {
  if (user.avatar_url) return <img className="avatar-img" src={imageSrc(user.avatar_url)} alt="" />
  return <span aria-hidden="true">{initialsOf(user.name)}</span>
}
