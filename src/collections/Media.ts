import path from 'path'
import type { CollectionConfig } from 'payload'

import { createFolderField, createTagField } from 'payload'

// Permite redirigir los archivos subidos a una carpeta con permisos de escritura en escritorio
const mediaStaticDir = process.env.WOWMEDIA_MEDIA_DIR
  ? path.resolve(process.env.WOWMEDIA_MEDIA_DIR)
  : 'media'

export const Media: CollectionConfig = {
  slug: 'media',
  access: {
    read: () => true,
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      required: true,
    },
    createFolderField({ relationTo: 'folders' }),
    createTagField({ relationTo: 'tags' }),
  ],
  upload: {
    staticDir: mediaStaticDir,
  },
}
