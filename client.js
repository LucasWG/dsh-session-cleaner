/**
 * Client half of the DeepSeek Harness session cleaner.
 *
 * Adds "Delete permanently" to every Session menu and "Delete Workspace and
 * sessions" to every Workspace menu, confirms the irreversible action, and
 * calls the Host routes that remove the logs and references. A Session the
 * running Host still holds in memory disappears from the sidebar immediately
 * through the hidden-ghost set; after the next Harness start it is gone from
 * the Host list as well.
 */

window.__ModuleLoader__.load({
  id: 'dsh-session-cleaner',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-session-cleaner'
    const DELETE_URL = '/plugins/dsh-session-cleaner/delete'
    const DELETE_WORKSPACE_URL = '/plugins/dsh-session-cleaner/delete-workspace'
    const DELETE_MANY_URL = '/plugins/dsh-session-cleaner/delete-many'
    const STORED_URL = '/plugins/dsh-session-cleaner/stored'
    const HIDDEN_KEY = 'dsh-session-cleaner:hidden'

    /** Copy for both menus, the dialog, and every stable failure code. */
    const en = {
      'menu.deleteSession': 'Delete permanently',
      'menu.deleteWorkspace': 'Delete Workspace and sessions…',
      'session.title': 'Delete this session permanently?',
      'session.desc': '“{title}” and its subagent sessions will be removed from this computer. This cannot be undone.',
      'session.warning': 'The conversation log, the sidebar references, and the cached projections are deleted. Files the conversation created in the Workspace and uploaded attachments stay on disk. If the session is open, that tab becomes invalid — close it afterwards.',
      'session.confirm': 'Delete permanently',
      'workspace.title': 'Delete this Workspace and its sessions?',
      'workspace.desc': '“{title}” will be removed from the Harness together with {count} session(s). The project folder and its files are not touched.',
      'workspace.warning': 'Every conversation log of this Workspace, including subagent sessions, is deleted and cannot be recovered. Open tabs of those sessions become invalid.',
      'workspace.confirm': 'Delete Workspace and sessions',
      'manager.open': 'Manage sessions',
      'manager.title': 'Manage sessions',
      'manager.subtitle': 'Select the conversations to delete permanently.',
      'manager.archivedOnly': 'Archived',
      'manager.all': 'All',
      'manager.selectAll': 'Select all',
      'manager.clear': 'Clear',
      'manager.count': '{n} of {total} selected',
      'manager.empty': 'No sessions match this filter.',
      'manager.ungrouped': 'Ungrouped',
      'manager.archived': 'Archived',
      'manager.running': 'Running',
      'manager.delete': 'Delete {n} session(s)…',
      'manager.confirmTitle': 'Delete {n} sessions permanently?',
      'manager.confirmDesc': 'The selected conversations and their subagent sessions will be removed from this computer. This cannot be undone.',
      'manager.confirmWarning': 'The conversation logs, the sidebar references, and the cached projections are deleted. Files created in the Workspaces and uploaded attachments stay on disk. Open tabs of these sessions become invalid.',
      'manager.confirm': 'Delete permanently',
      'manager.back': 'Back',
      'manager.close': 'Close',
      'dialog.cancel': 'Cancel',
      'dialog.pending': 'Deleting…',
      'error.bad-request': 'The Host refused the request. Reload the page and try again.',
      'error.session-running': 'The session still has a running turn. Wait for it to stop, then try again.',
      'error.session-active': 'The session still has work in progress (a job or a schedule). Stop it, then try again.',
      'error.session-not-found': 'The session is no longer stored in this Harness.',
      'error.workspace-not-found': 'The Workspace is no longer registered in this Harness.',
      'error.unsupported-backend': 'This Harness uses a session backend this plugin cannot clean (it needs the default JSONL backend).',
      'error.unsafe-layout': 'The stored session files are not in the expected layout, so nothing was deleted.',
      'error.unavailable': 'The Harness storage services are not available.',
      'error.delete-failed': 'Deletion did not finish. Check the Harness log for details.',
      'error.generic': 'The session could not be deleted.',
    }
    const pt = {
      'menu.deleteSession': 'Excluir permanentemente',
      'menu.deleteWorkspace': 'Excluir espaço de trabalho e sessões…',
      'session.title': 'Excluir esta sessão permanentemente?',
      'session.desc': '“{title}” e suas sessões de subagente serão removidas deste computador. Não é possível desfazer.',
      'session.warning': 'O histórico da conversa, as referências na barra lateral e as projeções em cache são apagados. Arquivos criados na pasta do projeto e anexos enviados permanecem no disco. Se a sessão estiver aberta, a aba fica inválida — feche-a depois.',
      'session.confirm': 'Excluir permanentemente',
      'workspace.title': 'Excluir este espaço de trabalho e as sessões?',
      'workspace.desc': '“{title}” será removido do Harness junto com {count} sessão(ões). A pasta do projeto e os arquivos não são tocados.',
      'workspace.warning': 'Todos os históricos deste espaço de trabalho, incluindo sessões de subagente, serão apagados e não poderão ser recuperados. Abas abertas dessas sessões ficam inválidas.',
      'workspace.confirm': 'Excluir espaço e sessões',
      'manager.open': 'Gerenciar sessões',
      'manager.title': 'Gerenciar sessões',
      'manager.subtitle': 'Selecione as conversas que deseja excluir permanentemente.',
      'manager.archivedOnly': 'Arquivadas',
      'manager.all': 'Todas',
      'manager.selectAll': 'Selecionar todas',
      'manager.clear': 'Limpar',
      'manager.count': '{n} de {total} selecionadas',
      'manager.empty': 'Nenhuma sessão corresponde a este filtro.',
      'manager.ungrouped': 'Desagrupado',
      'manager.archived': 'Arquivada',
      'manager.running': 'Em execução',
      'manager.delete': 'Excluir {n} sessão(ões)…',
      'manager.confirmTitle': 'Excluir {n} sessões permanentemente?',
      'manager.confirmDesc': 'As conversas selecionadas e suas sessões de subagente serão removidas deste computador. Não é possível desfazer.',
      'manager.confirmWarning': 'Os históricos, as referências na barra lateral e as projeções em cache são apagados. Arquivos criados nos espaços de trabalho e anexos enviados permanecem no disco. Abas abertas dessas sessões ficam inválidas.',
      'manager.confirm': 'Excluir permanentemente',
      'manager.back': 'Voltar',
      'manager.close': 'Fechar',
      'dialog.cancel': 'Cancelar',
      'dialog.pending': 'Excluindo…',
      'error.bad-request': 'O Host recusou a solicitação. Recarregue a página e tente novamente.',
      'error.session-running': 'A sessão ainda tem um turno em execução. Aguarde ele terminar e tente novamente.',
      'error.session-active': 'A sessão ainda tem trabalho em andamento (um job ou uma tarefa agendada). Pare-o e tente novamente.',
      'error.session-not-found': 'A sessão não está mais armazenada neste Harness.',
      'error.workspace-not-found': 'O espaço de trabalho não está mais registrado neste Harness.',
      'error.unsupported-backend': 'Este Harness usa um backend de sessões que este plugin não consegue limpar (é necessário o backend JSONL padrão).',
      'error.unsafe-layout': 'Os arquivos da sessão não estão no formato esperado, então nada foi apagado.',
      'error.unavailable': 'Os serviços de armazenamento do Harness não estão disponíveis.',
      'error.delete-failed': 'A exclusão não terminou. Consulte o log do Harness para detalhes.',
      'error.generic': 'Não foi possível excluir a sessão.',
    }
    const es = {
      'menu.deleteSession': 'Eliminar permanentemente',
      'menu.deleteWorkspace': 'Eliminar espacio de trabajo y sesiones…',
      'session.title': '¿Eliminar esta sesión permanentemente?',
      'session.desc': '«{title}» y sus sesiones de subagente se eliminarán de este equipo. Esta acción no se puede deshacer.',
      'session.warning': 'Se eliminan el registro de la conversación, las referencias de la barra lateral y las proyecciones en caché. Los archivos creados en la carpeta del proyecto y los adjuntos enviados permanecen en el disco. Si la sesión está abierta, esa pestaña queda inservible; ciérrala después.',
      'session.confirm': 'Eliminar permanentemente',
      'workspace.title': '¿Eliminar este espacio de trabajo y sus sesiones?',
      'workspace.desc': '«{title}» se eliminará del Harness junto con {count} sesión(es). La carpeta del proyecto y sus archivos no se tocan.',
      'workspace.warning': 'Todos los historiales de este espacio de trabajo, incluidas las sesiones de subagente, se eliminan y no se pueden recuperar. Las pestañas abiertas de esas sesiones quedan inservibles.',
      'workspace.confirm': 'Eliminar espacio y sesiones',
      'manager.open': 'Gestionar sesiones',
      'manager.title': 'Gestionar sesiones',
      'manager.subtitle': 'Selecciona las conversaciones que quieres eliminar permanentemente.',
      'manager.archivedOnly': 'Archivadas',
      'manager.all': 'Todas',
      'manager.selectAll': 'Seleccionar todas',
      'manager.clear': 'Limpiar',
      'manager.count': '{n} de {total} seleccionadas',
      'manager.empty': 'Ninguna sesión coincide con este filtro.',
      'manager.ungrouped': 'Sin agrupar',
      'manager.archived': 'Archivada',
      'manager.running': 'En ejecución',
      'manager.delete': 'Eliminar {n} sesión(es)…',
      'manager.confirmTitle': '¿Eliminar {n} sesiones permanentemente?',
      'manager.confirmDesc': 'Las conversaciones seleccionadas y sus sesiones de subagente se eliminarán de este equipo. Esta acción no se puede deshacer.',
      'manager.confirmWarning': 'Se eliminan los registros de conversación, las referencias de la barra lateral y las proyecciones en caché. Los archivos creados en los espacios de trabajo y los adjuntos enviados permanecen en el disco. Las pestañas abiertas de esas sesiones quedan inservibles.',
      'manager.confirm': 'Eliminar permanentemente',
      'manager.back': 'Volver',
      'manager.close': 'Cerrar',
      'dialog.cancel': 'Cancelar',
      'dialog.pending': 'Eliminando…',
      'error.bad-request': 'El Host rechazó la solicitud. Vuelve a cargar la página e inténtalo de nuevo.',
      'error.session-running': 'La sesión todavía tiene un turno en ejecución. Espera a que termine e inténtalo de nuevo.',
      'error.session-active': 'La sesión todavía tiene trabajo en curso (un trabajo o una tarea programada). Detenlo e inténtalo de nuevo.',
      'error.session-not-found': 'La sesión ya no está almacenada en este Harness.',
      'error.workspace-not-found': 'El espacio de trabajo ya no está registrado en este Harness.',
      'error.unsupported-backend': 'Este Harness usa un backend de sesiones que este plugin no puede limpiar (se necesita el backend JSONL predeterminado).',
      'error.unsafe-layout': 'Los archivos de la sesión no tienen el formato esperado, así que no se eliminó nada.',
      'error.unavailable': 'Los servicios de almacenamiento del Harness no están disponibles.',
      'error.delete-failed': 'La eliminación no terminó. Revisa el registro del Harness para más detalles.',
      'error.generic': 'No se pudo eliminar la sesión.',
    }
    const zh = {
      'menu.deleteSession': '永久删除',
      'menu.deleteWorkspace': '删除工作区及其会话…',
      'session.title': '永久删除此会话？',
      'session.desc': '“{title}”及其子智能体会话将从这台电脑上删除，且无法恢复。',
      'session.warning': '会话记录、侧栏引用和缓存的投影数据都会被删除。会话在工作区中创建的文件和上传的附件仍保留在磁盘上。如果会话处于打开状态，该标签页会失效，之后请关闭它。',
      'session.confirm': '永久删除',
      'workspace.title': '删除此工作区及其会话？',
      'workspace.desc': '“{title}”及其 {count} 个会话将从 Harness 中删除。项目文件夹及其文件不会被改动。',
      'workspace.warning': '此工作区的所有会话记录（包括子智能体会话）都会被删除且无法恢复。这些会话的打开标签页会失效。',
      'workspace.confirm': '删除工作区和会话',
      'manager.open': '管理会话',
      'manager.title': '管理会话',
      'manager.subtitle': '选择要永久删除的会话。',
      'manager.archivedOnly': '已归档',
      'manager.all': '全部',
      'manager.selectAll': '全选',
      'manager.clear': '清除',
      'manager.count': '已选择 {n}/{total}',
      'manager.empty': '没有符合此筛选条件的会话。',
      'manager.ungrouped': '未分组',
      'manager.archived': '已归档',
      'manager.running': '运行中',
      'manager.delete': '删除 {n} 个会话…',
      'manager.confirmTitle': '永久删除 {n} 个会话？',
      'manager.confirmDesc': '所选会话及其子智能体会话将从这台电脑上删除，且无法恢复。',
      'manager.confirmWarning': '会话记录、侧栏引用和缓存的投影数据都会被删除。工作区中创建的文件和上传的附件仍保留在磁盘上。这些会话的打开标签页会失效。',
      'manager.confirm': '永久删除',
      'manager.back': '返回',
      'manager.close': '关闭',
      'dialog.cancel': '取消',
      'dialog.pending': '正在删除…',
      'error.bad-request': 'Host 拒绝了该请求。请刷新页面后重试。',
      'error.session-running': '该会话仍有正在运行的回合。请等待其结束后重试。',
      'error.session-active': '该会话仍有进行中的工作（任务或定时提醒）。请先停止它再重试。',
      'error.session-not-found': '该会话已不再存储在此 Harness 中。',
      'error.workspace-not-found': '该工作区已不再注册在此 Harness 中。',
      'error.unsupported-backend': '此 Harness 使用的会话后端无法被本插件清理（需要默认的 JSONL 后端）。',
      'error.unsafe-layout': '已存储的会话文件不符合预期布局，因此未删除任何内容。',
      'error.unavailable': 'Harness 存储服务不可用。',
      'error.delete-failed': '删除未完成。请查看 Harness 日志了解详情。',
      'error.generic': '无法删除该会话。',
    }

    const STYLES = `
      .dsc-ghost-row { display: none !important; }
      .dsc-manage {
        display: flex;
        align-items: center;
        gap: 8px;
        box-sizing: border-box;
        width: 100%;
        height: 34px;
        margin: 0;
        padding: 0 8px;
        border: 0;
        border-radius: var(--dsw-radius-sm, 6px);
        background: transparent;
        color: var(--dsw-alias-label-secondary, #555);
        font: inherit;
        font-size: 13px;
        line-height: 18px;
        text-align: left;
        cursor: pointer;
        overflow: hidden;
        white-space: nowrap;
      }
      .dsc-manage:hover {
        background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05));
        color: var(--dsw-alias-label-primary, #111);
      }
      .dsc-manage-label {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .dsc-manage.dsc-manage-rail {
        justify-content: center;
        width: 30px;
        height: 30px;
        margin: 4px auto 0;
        padding: 0;
      }
      .dsc-manager {
        width: min(620px, 100%);
        max-height: min(78vh, 760px);
      }
      .dsc-manager-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
      }
      .dsc-manager-headtext {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .dsc-close {
        appearance: none;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--dsw-alias-label-secondary, #555);
        font-size: 18px;
        line-height: 24px;
        width: 28px;
        height: 28px;
        cursor: pointer;
      }
      .dsc-close:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
      .dsc-toolbar {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .dsc-chip {
        appearance: none;
        border: 0.5px solid var(--dsw-alias-border-l4, #ddd);
        border-radius: 999px;
        background: transparent;
        color: var(--dsw-alias-label-secondary, #555);
        font: inherit;
        font-size: 12px;
        line-height: 18px;
        padding: 3px 10px;
        cursor: pointer;
      }
      .dsc-chip[aria-pressed="true"] {
        border-color: transparent;
        background: var(--dsw-alias-interactive-bg-active, rgba(0, 0, 0, 0.08));
        color: var(--dsw-alias-label-primary, #111);
      }
      .dsc-link {
        appearance: none;
        border: 0;
        background: transparent;
        color: var(--dsw-alias-link, #4b6bfb);
        font: inherit;
        font-size: 12px;
        line-height: 18px;
        padding: 0;
        cursor: pointer;
      }
      .dsc-count {
        margin-left: auto;
        font-size: 12px;
        color: var(--dsw-alias-label-caption, #777);
      }
      .dsc-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
        margin: 0;
        padding: 2px;
        list-style: none;
        overflow-y: auto;
        max-height: 46vh;
        border: 0.5px solid var(--dsw-alias-border-l4, #ddd);
        border-radius: var(--dsw-radius-md, 10px);
      }
      .dsc-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 7px 8px;
        border-radius: 8px;
        cursor: pointer;
      }
      .dsc-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
      .dsc-row input { accent-color: var(--dsw-alias-brand-primary, #4b6bfb); }
      .dsc-row-main {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
        flex: 1;
      }
      .dsc-row-title {
        font-size: 13px;
        line-height: 19px;
        color: var(--dsw-alias-label-primary, #111);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dsc-row-meta {
        font-size: 11px;
        line-height: 16px;
        color: var(--dsw-alias-label-caption, #777);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dsc-badge {
        flex: none;
        padding: 1px 7px;
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-3, #f2f2f3);
        color: var(--dsw-alias-label-secondary, #555);
        font-size: 11px;
        line-height: 16px;
      }
      .dsc-empty {
        padding: 24px 8px;
        text-align: center;
        font-size: 13px;
        color: var(--dsw-alias-label-caption, #777);
      }
      .dsc-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.32));
        backdrop-filter: var(--dsw-mask-blur, none);
        animation: dsc-fade 120ms var(--ds-ease-in-out, ease-out);
      }
      .dsc-dialog {
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 12px;
        width: min(440px, 100%);
        padding: 22px 22px 18px;
        border-radius: var(--dsw-radius-panel, 16px);
        background: var(--dsw-alias-bg-layer-2, #fff);
        color: var(--dsw-alias-label-primary, #111);
        box-shadow: var(--dsw-elevation-prominent, 0 18px 50px rgba(0, 0, 0, 0.28));
      }
      .dsc-title {
        margin: 0;
        font-size: 16px;
        line-height: 24px;
        font-weight: 600;
      }
      .dsc-text {
        margin: 0;
        font-size: 13px;
        line-height: 20px;
        color: var(--dsw-alias-label-secondary, #555);
        overflow-wrap: anywhere;
      }
      .dsc-warning {
        margin: 0;
        padding: 10px 12px;
        border-radius: var(--dsw-radius-md, 10px);
        background: var(--dsw-alias-bg-layer-3, #f6f6f7);
        font-size: 12px;
        line-height: 18px;
        color: var(--dsw-alias-label-secondary, #555);
      }
      .dsc-status {
        font-size: 12px;
        line-height: 18px;
        color: var(--dsw-alias-label-secondary, #555);
      }
      .dsc-error {
        font-size: 12px;
        line-height: 18px;
        color: var(--dsw-alias-state-error-primary, #d33);
      }
      .dsc-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 4px;
      }
      .dsc-button {
        appearance: none;
        border: 0.5px solid var(--dsw-alias-border-l4, #ddd);
        border-radius: 999px;
        background: transparent;
        color: var(--dsw-alias-label-primary, #111);
        font: inherit;
        font-size: 13px;
        line-height: 20px;
        padding: 6px 16px;
        cursor: pointer;
      }
      .dsc-button:hover:not(:disabled) {
        background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05));
      }
      .dsc-button:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary, #4b6bfb);
        outline-offset: 2px;
      }
      .dsc-button:disabled {
        cursor: default;
        opacity: 0.55;
      }
      .dsc-danger {
        border-color: transparent;
        background: var(--dsw-alias-state-error-primary, #d33);
        color: #fff;
      }
      .dsc-danger:hover:not(:disabled) {
        background: var(--dsw-alias-state-error-primary, #d33);
        filter: brightness(0.94);
      }
      @keyframes dsc-fade {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @media (prefers-reduced-motion: reduce) {
        .dsc-backdrop { animation: none; }
      }
    `

    /** Trash glyph used by both menu entries. */
    function TrashIcon(props) {
      const size = props && props.size ? props.size : 16
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        'aria-hidden': 'true', focusable: 'false',
      },
      h('path', { d: 'M3 4.5h10M6.2 4.5V3.2c0-.4.3-.7.7-.7h2.2c.4 0 .7.3.7.7v1.3', stroke: 'currentColor', 'stroke-width': '1.3', 'stroke-linecap': 'round' }),
      h('path', { d: 'M4.6 4.5l.6 8.2c.05.6.55 1 1.15 1h3.3c.6 0 1.1-.4 1.15-1l.6-8.2', stroke: 'currentColor', 'stroke-width': '1.3', 'stroke-linejoin': 'round' }),
      h('path', { d: 'M6.7 7v4.2M9.3 7v4.2', stroke: 'currentColor', 'stroke-width': '1.2', 'stroke-linecap': 'round' }))
    }

    /**
     * Tiny external store: a menu action writes the pending request and the
     * overlay component re-renders through useSyncExternalStore.
     * @returns the store handle.
     */
    function createStore() {
      let value = null
      const listeners = new Set()
      return {
        get() { return value },
        set(next) {
          value = next
          for (const listener of [...listeners]) listener()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }
    }

    /** Read the pending request reactively. */
    function usePending(store) {
      return React.useSyncExternalStore(store.subscribe, store.get, store.get)
    }

    /**
     * Read the ids this browser already removed from a live Host list.
     * @returns stored session ids.
     */
    function loadHidden() {
      try {
        const parsed = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]')
        return new Set(Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string') : [])
      } catch {
        return new Set()
      }
    }

    /** Persist a bounded newest-last list of hidden ids. */
    function saveHidden(hidden) {
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden].slice(-1000)))
      } catch {
        // Storage disabled: hiding still works for this page, just not across reloads.
      }
    }

    return {
      inject: ['slots', 'locale', 'contextMenus', 'workspaces', 'sessions'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        const workspaces = ctx.get('workspaces')
        const sessions = ctx.get('sessions')
        const pending = createStore()
        const managerOpen = createStore()
        const hidden = loadHidden()
        let busy = false

        ctx.effect(() => ctx.locale.register(NS, { en, pt, es, zh }), 'dsh-session-cleaner: dictionaries')
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.plugin = NS
          style.textContent = STYLES
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'dsh-session-cleaner: styles')

        /**
         * Hide the rows of sessions whose logs no longer exist but which the
         * running Host still lists from memory. Rows are re-created on every
         * list update, so a subtree observer re-applies the class.
         */
        function hideDeletedRows() {
          if (hidden.size === 0) return
          for (const row of document.querySelectorAll('[data-row-key^="session:"]')) {
            const key = row.getAttribute('data-row-key') || ''
            row.classList.toggle('dsc-ghost-row', hidden.has(key.slice('session:'.length)))
          }
        }
        const observer = new MutationObserver(() => { hideDeletedRows() })
        observer.observe(document.body, { childList: true, subtree: true })
        hideDeletedRows()
        ctx.effect(() => () => { observer.disconnect() }, 'dsh-session-cleaner: row hiding')
        /** Remember the sessions just deleted and hide their rows at once. */
        const markHidden = (ids) => {
          for (const id of ids) if (typeof id === 'string') hidden.add(id)
          saveHidden(hidden)
          hideDeletedRows()
        }

        /**
         * Hide a row the Host still lists from memory after its log is gone
         * (the session was deleted while live, or removed outside this
         * plugin). The next Harness start drops it from the Host list.
         */
        let reconciling = false
        const reconcileGhosts = async () => {
          if (reconciling) return
          reconciling = true
          try {
            const response = await fetch(STORED_URL, {
              headers: { accept: 'application/json' },
              cache: 'no-store',
            })
            if (!response.ok) return
            const body = await response.json()
            if (body === null || body.ok !== true || !Array.isArray(body.ids)) return
            const stored = new Set(body.ids)
            const list = sessions.list.getSnapshot()
            let changed = false
            for (const id of list.ids || []) {
              const summary = list.byId[id]
              // A blank selected draft has no log yet by design; never hide it.
              if (summary === undefined || summary.blank === true) continue
              if (!stored.has(id) && !hidden.has(id)) {
                hidden.add(id)
                changed = true
              }
            }
            if (changed) {
              saveHidden(hidden)
              hideDeletedRows()
            }
          } catch (error) {
            console.warn('[dsh-session-cleaner] stored-session reconciliation failed:', error)
          } finally {
            reconciling = false
          }
        }
        let reconcileTimer
        const unsubscribeList = sessions.list.subscribe(() => {
          window.clearTimeout(reconcileTimer)
          reconcileTimer = window.setTimeout(() => { void reconcileGhosts() }, 1000)
        })
        ctx.effect(() => () => {
          unsubscribeList()
          window.clearTimeout(reconcileTimer)
        }, 'dsh-session-cleaner: ghost reconciliation')
        void reconcileGhosts()

        /**
         * Translate one stable Host failure code; unknown codes keep the
         * Host's own message.
         * @param code - Host failure code.
         * @param fallback - Host message for unknown codes.
         * @param translate - active translator.
         * @returns display text.
         */
        function failureText(code, fallback, translate) {
          const key = `error.${code}`
          const text = translate(key)
          return text === key ? (fallback || translate('error.generic')) : text
        }

        /**
         * Confirmation dialog for a Session or a whole Workspace.
         * @param props - slot runtime and the bound locale seat.
         * @returns the dialog, or null while nothing is pending.
         */
        function ConfirmDialog(props) {
          const request = usePending(pending)
          const [error, setError] = React.useState(null)
          const [working, setWorking] = React.useState(false)
          const cancelRef = React.useRef(null)
          const requestKey = request === null
            ? null
            : request.kind === 'session' ? `session:${request.sessionId}` : `workspace:${request.workspaceId}`
          const translate = props && props.t ? props.t : t

          React.useEffect(() => {
            if (requestKey === null) return undefined
            setError(null)
            setWorking(false)
            busy = false
            const onKey = (event) => {
              if (event.key !== 'Escape' || busy) return
              event.preventDefault()
              pending.set(null)
            }
            document.addEventListener('keydown', onKey)
            const focusTimer = window.setTimeout(() => { cancelRef.current?.focus() }, 0)
            return () => {
              document.removeEventListener('keydown', onKey)
              window.clearTimeout(focusTimer)
            }
          }, [requestKey])

          if (request === null) return null

          const close = () => { if (!working) pending.set(null) }
          const confirm = async () => {
            if (working) return
            setWorking(true)
            busy = true
            setError(null)
            try {
              const url = request.kind === 'workspace' ? DELETE_WORKSPACE_URL : DELETE_URL
              const payload = request.kind === 'workspace'
                ? { workspaceId: request.workspaceId }
                : { sessionId: request.sessionId }
              const response = await fetch(url, {
                method: 'POST',
                headers: { 'content-type': 'application/json', accept: 'application/json' },
                cache: 'no-store',
                body: JSON.stringify(payload),
              })
              let body = null
              try { body = await response.json() } catch { body = null }
              if (!response.ok || body === null || body.ok !== true) {
                throw { code: body && body.code, message: body && body.message }
              }
              markHidden(Array.isArray(body.hiddenIds) ? body.hiddenIds : [])
              pending.set(null)
              try { await sessions?.refresh?.() } catch (refreshError) {
                console.warn('[dsh-session-cleaner] deleted the data but the session list refresh failed:', refreshError)
              }
            } catch (failure) {
              if (failure instanceof Error) setError(failure.message)
              else setError(failureText(failure?.code, failure?.message, translate))
            } finally {
              setWorking(false)
              busy = false
            }
          }

          const isWorkspace = request.kind === 'workspace'
          const title = request.displayTitle || (isWorkspace ? request.workspaceId : request.sessionId)
          const dialogTitle = translate(isWorkspace ? 'workspace.title' : 'session.title')
          const description = translate(isWorkspace ? 'workspace.desc' : 'session.desc',
            { title, count: isWorkspace ? request.sessionCount : 1 })
          return h('div', {
            className: 'dsc-backdrop',
            onMouseDown: (event) => { if (event.target === event.currentTarget) close() },
          },
          h('div', {
            className: 'dsc-dialog',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-labelledby': 'dsc-title',
            'aria-busy': working ? 'true' : undefined,
          },
          h('h2', { className: 'dsc-title', id: 'dsc-title' }, dialogTitle),
          h('p', { className: 'dsc-text' }, description),
          h('p', { className: 'dsc-warning' }, translate(isWorkspace ? 'workspace.warning' : 'session.warning')),
          working && h('div', { className: 'dsc-status', role: 'status' }, translate('dialog.pending')),
          error !== null && h('div', { className: 'dsc-error', role: 'alert' }, error),
          h('div', { className: 'dsc-actions' },
            h('button', {
              ref: cancelRef, type: 'button', className: 'dsc-button', disabled: working,
              onClick: close,
            }, translate('dialog.cancel')),
            h('button', {
              type: 'button', className: 'dsc-button dsc-danger', disabled: working,
              onClick: () => { void confirm() },
            }, translate(isWorkspace ? 'workspace.confirm' : 'session.confirm')))))
        }

        // Stable snapshot readers for the manager; the renderer's hooks only
        // need the source identity to stay put across renders.
        const readSessions = () => sessions.list.getSnapshot()
        const subscribeSessions = listener => sessions.list.subscribe(listener)
        const readWorkspaces = () => workspaces.list.getSnapshot()
        const subscribeWorkspaces = listener => workspaces.list.subscribe(listener)

        /**
         * Bulk manager: filter sessions, select several, and delete them in
         * one Host request. Its list and selection live in this overlay, so
         * it works for archived and unarchived rows alike.
         * @param props - slot runtime and the bound locale seat.
         * @returns the manager, or null while it is closed.
         */
        function ManagerDialog(props) {
          const open = usePending(managerOpen)
          const list = React.useSyncExternalStore(subscribeSessions, readSessions, readSessions)
          const workspaceList = React.useSyncExternalStore(subscribeWorkspaces, readWorkspaces, readWorkspaces)
          const [selected, setSelected] = React.useState(() => new Set())
          const [archivedOnly, setArchivedOnly] = React.useState(false)
          const [confirming, setConfirming] = React.useState(false)
          const [working, setWorking] = React.useState(false)
          const [error, setError] = React.useState(null)
          const closeRef = React.useRef(null)
          const translate = props && props.t ? props.t : t

          React.useEffect(() => {
            if (!open) return
            setSelected(new Set())
            setArchivedOnly(false)
            setConfirming(false)
            setWorking(false)
            setError(null)
          }, [open])

          React.useEffect(() => {
            if (!open) return undefined
            const onKey = (event) => {
              if (event.key !== 'Escape' || working) return
              event.preventDefault()
              if (confirming) setConfirming(false)
              else managerOpen.set(false)
            }
            document.addEventListener('keydown', onKey)
            const focusTimer = window.setTimeout(() => { closeRef.current?.focus() }, 0)
            return () => {
              document.removeEventListener('keydown', onKey)
              window.clearTimeout(focusTimer)
            }
          }, [open, confirming, working])

          if (!open) return null

          const archived = new Set(workspaceList.archivedSessionIds || [])
          const workspaceName = new Map()
          for (const item of workspaceList.items || []) {
            for (const id of item.sessionIds || []) workspaceName.set(id, item.title)
          }
          const rows = (list.ids || [])
            .map(id => list.byId[id])
            .filter(summary => summary !== undefined)
            .filter(summary => summary.origin === undefined)
            .filter(summary => !hidden.has(summary.sessionId))
            .filter(summary => !archivedOnly || archived.has(summary.sessionId))
            .sort((left, right) => right.updatedAt - left.updatedAt)
          const toggle = (id) => {
            setSelected((previous) => {
              const next = new Set(previous)
              if (next.has(id)) next.delete(id)
              else next.add(id)
              return next
            })
          }
          const selectVisible = () => {
            setSelected((previous) => {
              const next = new Set(previous)
              for (const summary of rows) next.add(summary.sessionId)
              return next
            })
          }
          const confirmBulk = async () => {
            if (working || selected.size === 0) return
            setWorking(true)
            setError(null)
            try {
              const response = await fetch(DELETE_MANY_URL, {
                method: 'POST',
                headers: { 'content-type': 'application/json', accept: 'application/json' },
                cache: 'no-store',
                body: JSON.stringify({ sessionIds: [...selected] }),
              })
              let body = null
              try { body = await response.json() } catch { body = null }
              if (!response.ok || body === null || body.ok !== true) {
                throw { code: body && body.code, message: body && body.message }
              }
              markHidden(Array.isArray(body.hiddenIds) ? body.hiddenIds : [...selected])
              managerOpen.set(false)
              try { await sessions.refresh() } catch (refreshError) {
                console.warn('[dsh-session-cleaner] deleted the sessions but the list refresh failed:', refreshError)
              }
            } catch (failure) {
              if (failure instanceof Error) setError(failure.message)
              else setError(failureText(failure?.code, failure?.message, translate))
            } finally {
              setWorking(false)
            }
          }

          if (confirming) {
            return h('div', {
              className: 'dsc-backdrop',
              onMouseDown: (event) => {
                if (event.target === event.currentTarget && !working) setConfirming(false)
              },
            },
            h('div', {
              className: 'dsc-dialog',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-labelledby': 'dsc-bulk-title',
            },
            h('h2', { className: 'dsc-title', id: 'dsc-bulk-title' },
              translate('manager.confirmTitle', { n: selected.size })),
            h('p', { className: 'dsc-text' }, translate('manager.confirmDesc', { n: selected.size })),
            h('p', { className: 'dsc-warning' }, translate('manager.confirmWarning')),
            working && h('div', { className: 'dsc-status', role: 'status' }, translate('dialog.pending')),
            error !== null && h('div', { className: 'dsc-error', role: 'alert' }, error),
            h('div', { className: 'dsc-actions' },
              h('button', {
                type: 'button', className: 'dsc-button', disabled: working,
                onClick: () => { setConfirming(false) },
              }, translate('manager.back')),
              h('button', {
                type: 'button', className: 'dsc-button dsc-danger', disabled: working,
                onClick: () => { void confirmBulk() },
              }, translate('manager.confirm')))))
          }

          return h('div', {
            className: 'dsc-backdrop',
            onMouseDown: (event) => {
              if (event.target === event.currentTarget && !working) managerOpen.set(false)
            },
          },
          h('div', {
            className: 'dsc-dialog dsc-manager',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-labelledby': 'dsc-manager-title',
          },
          h('div', { className: 'dsc-manager-head' },
            h('div', { className: 'dsc-manager-headtext' },
              h('h2', { className: 'dsc-title', id: 'dsc-manager-title' }, translate('manager.title')),
              h('p', { className: 'dsc-text' }, translate('manager.subtitle'))),
            h('button', {
              ref: closeRef, type: 'button', className: 'dsc-close',
              'aria-label': translate('manager.close'),
              onClick: () => { if (!working) managerOpen.set(false) },
            }, '×')),
          h('div', { className: 'dsc-toolbar' },
            h('button', {
              type: 'button', className: 'dsc-chip', 'aria-pressed': archivedOnly ? 'true' : 'false',
              onClick: () => { setArchivedOnly(true) },
            }, translate('manager.archivedOnly')),
            h('button', {
              type: 'button', className: 'dsc-chip', 'aria-pressed': archivedOnly ? 'false' : 'true',
              onClick: () => { setArchivedOnly(false) },
            }, translate('manager.all')),
            h('button', { type: 'button', className: 'dsc-link', onClick: selectVisible }, translate('manager.selectAll')),
            h('button', { type: 'button', className: 'dsc-link', onClick: () => { setSelected(new Set()) } }, translate('manager.clear')),
            h('span', { className: 'dsc-count' }, translate('manager.count', { n: selected.size, total: rows.length }))),
          rows.length === 0
            ? h('div', { className: 'dsc-empty' }, translate('manager.empty'))
            : h('ul', { className: 'dsc-list', 'aria-label': translate('manager.title') },
              rows.map(summary => h('li', {
                key: summary.sessionId,
                'data-session-id': summary.sessionId,
              },
                h('label', { className: 'dsc-row' },
                  h('input', {
                    type: 'checkbox',
                    checked: selected.has(summary.sessionId),
                    onChange: () => { toggle(summary.sessionId) },
                  }),
                  h('span', { className: 'dsc-row-main' },
                    h('span', { className: 'dsc-row-title' }, summary.displayTitle || summary.sessionId),
                    h('span', { className: 'dsc-row-meta' },
                      [workspaceName.get(summary.sessionId) || translate('manager.ungrouped'),
                        archived.has(summary.sessionId) ? translate('manager.archived') : null]
                        .filter(Boolean).join(' · '))),
                  summary.running ? h('span', { className: 'dsc-badge' }, translate('manager.running')) : null)))),
          working && h('div', { className: 'dsc-status', role: 'status' }, translate('dialog.pending')),
          error !== null && h('div', { className: 'dsc-error', role: 'alert' }, error),
          h('div', { className: 'dsc-actions' },
            h('button', {
              type: 'button', className: 'dsc-button', disabled: working,
              onClick: () => { managerOpen.set(false) },
            }, translate('dialog.cancel')),
            h('button', {
              type: 'button', className: 'dsc-button dsc-danger',
              disabled: working || selected.size === 0,
              onClick: () => { setConfirming(true) },
            }, translate('manager.delete', { n: selected.size })))))
        }

        /**
         * Sidebar-footer entry that opens the bulk manager.
         * @param props - footer owner share and the bound locale seat.
         * @returns the manage button.
         */
        function ManageRow(props) {
          const wide = !props || props.wide !== false
          const translate = props && props.t ? props.t : t
          return h('button', {
            type: 'button',
            className: wide ? 'dsc-manage' : 'dsc-manage dsc-manage-rail',
            title: translate('manager.open'),
            'aria-label': translate('manager.open'),
            onClick: () => { managerOpen.set(true) },
          },
          h(TrashIcon, { size: 16 }),
          wide ? h('span', { className: 'dsc-manage-label' }, translate('manager.open')) : null)
        }

        // The icon slot renders one glyph by key; both menu actions name it.
        ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
          name: 'contextMenu.icon',
          key: 'session-cleaner.trash',
        }, TrashIcon))

        // The dialog must outlive the row menu that raised it.
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'dsh-session-cleaner.confirm',
          order: 900,
          locale: NS,
        }, ConfirmDialog))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'dsh-session-cleaner.manager',
          order: 901,
          locale: NS,
        }, ManagerDialog))
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'dsh-session-cleaner.manage',
          order: 0,
          locale: NS,
        }, ManageRow))

        ctx.effect(() => ctx.contextMenus.register({
          id: 'dsh-session-cleaner.delete',
          target: 'session',
          order: 700,
          observe: () => [workspaces.list, ctx.locale],
          resolve: ({ sessionId, displayTitle }) => [{
            id: 'dsh-session-cleaner.delete',
            label: t('menu.deleteSession'),
            icon: { key: 'session-cleaner.trash' },
            danger: true,
            separatorBefore: true,
            run: () => { pending.set({ kind: 'session', sessionId, displayTitle }) },
          }],
        }), 'dsh-session-cleaner: session menu action')

        ctx.effect(() => ctx.contextMenus.register({
          id: 'dsh-session-cleaner.delete-workspace',
          target: 'workspace',
          order: 400,
          observe: () => [workspaces.list, ctx.locale],
          resolve: ({ workspaceId, displayTitle }) => {
            const workspace = workspaces.list.getSnapshot().items
              .find(candidate => candidate.workspaceId === workspaceId)
            const sessionCount = workspace === undefined ? 0 : workspace.sessionIds.length
            if (sessionCount === 0) return []
            return [{
              id: 'dsh-session-cleaner.delete-workspace',
              label: t('menu.deleteWorkspace'),
              icon: { key: 'session-cleaner.trash' },
              danger: true,
              separatorBefore: true,
              run: () => { pending.set({ kind: 'workspace', workspaceId, displayTitle, sessionCount }) },
            }]
          },
        }), 'dsh-session-cleaner: workspace menu action')
      },
    }
  },
})
