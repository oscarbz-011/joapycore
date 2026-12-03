import { User } from '@prisma/client';

// sessionsValidAfter es interno — nunca va al cliente
export type SafeUser = Omit<User, 'passwordHash' | 'sessionsValidAfter'>;

export type SafeUserWithRoles = SafeUser & {
  roles: Array<{ id: string; name: string; isSystem: boolean }>;
  extraPermissions: string[];
};

export function toSafeUser(user: User): SafeUser {
  const { passwordHash: _h, sessionsValidAfter: _s, ...safe } = user;
  return safe;
}

export function toSafeUserWithRoles(
  user: User & {
    userRoles: Array<{
      role: { id: string; name: string; isSystem: boolean };
    }>;
    userPermissions: Array<{ permission: { key: string } }>;
  },
): SafeUserWithRoles {
  const {
    passwordHash: _h,
    sessionsValidAfter: _s,
    userRoles,
    userPermissions,
    ...safe
  } = user;
  return {
    ...safe,
    roles: userRoles.map((ur) => ur.role),
    extraPermissions: userPermissions.map((up) => up.permission.key),
  };
}
