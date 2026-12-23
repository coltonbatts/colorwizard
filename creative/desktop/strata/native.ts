import { invoke } from '@tauri-apps/api/core'
import { setDesktop } from '../../shared/save'

setDesktop({
  save: (name, body) => invoke<boolean>('save_file', body, { headers: { 'file-name': name } }),
  page: (html) => invoke('open_page', { html }),
})
