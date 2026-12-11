import type { Access, CollectionConfig, FieldAccess } from 'payload'

const isAppUser = (user: unknown): user is { id: string | number; collection: 'users'; role?: string } =>
  Boolean(user && typeof user === 'object' && 'collection' in user && user.collection === 'users')

const isAdministrator: Access = ({ req }) =>
  isAppUser(req.user) && req.user.role === 'administrador'

const isAdministratorField: FieldAccess = ({ req }) =>
  isAppUser(req.user) && req.user.role === 'administrador'

const ownProfileOrAdministrator: Access = ({ req }) => {
  if (!isAppUser(req.user)) return false
  if (req.user.role === 'administrador') return true
  return { id: { equals: req.user.id } }
}

export const Users: CollectionConfig = {
  slug: 'users',
  auth: {
    loginWithUsername: {
      allowEmailLogin: false,
      requireEmail: false,
      requireUsername: true,
    },
  },
  admin: {
    hidden: true,
    useAsTitle: 'name',
  },
  access: {
    create: isAdministrator,
    delete: isAdministrator,
    read: ownProfileOrAdministrator,
    update: ownProfileOrAdministrator,
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'role',
      type: 'select',
      required: true,
      defaultValue: 'operador',
      saveToJWT: true,
      options: [
        { label: 'Administrador', value: 'administrador' },
        { label: 'Operador', value: 'operador' },
      ],
      access: {
        create: isAdministratorField,
        update: isAdministratorField,
      },
    },
  ],
  versions: false,
}
