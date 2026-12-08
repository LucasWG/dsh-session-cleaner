/**
 * Client half of the DeepSeek Harness session cleaner.
 *
 * Adds one "Delete permanently" row to the "..." menu of an archived session,
 * opens an irreversible-action confirmation, and calls the Host route that
 * removes the logs and references. The confirmation lives in the frame-wide
 * overlay slot, so it outlives the row menu that raised it.
 */

window.__ModuleLoader__.load({
  id: 'dsh-session-cleaner',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-session-cleaner'
    const DELETE_URL = '/plugins/dsh-session-cleaner/delete'

    /** Copy for the menu, the dialog, and every stable failure code. */
    const en = {
      'menu.delete': 'Delete permanently',
      'dialog.title': 'Delete this session permanently?',
      'dialog.desc': '“{title}” and its subagent sessions will be removed from this computer. This cannot be undone.',
      'dialog.warning': 'The conversation log, the sidebar references, and the cached projections are deleted. Files the conversation created in the Workspace and uploaded attachments stay on disk.',
      'dialog.cancel': 'Cancel',
      'dialog.confirm': 'Delete permanently',
      'dialog.pending': 'Deleting…',
      'dialog.close': 'Close',
      'dialog.forceWarning': 'The session is still open in this Harness. Deleting it anyway erases the history and leaves that open tab invalid; close the tab afterwards.',
      'dialog.forceConfirm': 'Delete anyway',
      'error.bad-request': 'The Host refused the request. Reload the page and try again.',
      'error.session-live': 'The session is open or running. Close its tab and try again.',
      'error.session-running': 'The session still has a running turn. Wait for it to stop, then try again.',
      'error.session-not-archived': 'Archive the session before deleting it.',
      'error.unsupported-backend': 'This Harness uses a session backend this plugin cannot clean (it needs the default JSONL backend).',
      'error.unsafe-layout': 'The stored session files are not in the expected layout, so nothing was deleted.',
      'error.unavailable': 'The Harness storage services are not available.',
      'error.delete-failed': 'Deletion did not finish. Check the Harness log for details.',
      'error.generic': 'The session could not be deleted.',
    }
    const pt = {
      'menu.delete': 'Excluir permanentemente',
      'dialog.title': 'Excluir esta sessão permanentemente?',
      'dialog.desc': '“{title}” e suas sessões de subagente serão removidas deste computador. Não é possível desfazer.',
      'dialog.warning': 'O histórico da conversa, as referências na barra lateral e as projeções em cache são apagados. Arquivos criados na pasta do projeto e anexos enviados permanecem no disco.',
      'dialog.cancel': 'Cancelar',
      'dialog.confirm': 'Excluir permanentemente',
      'dialog.pending': 'Excluindo…',
      'dialog.close': 'Fechar',
      'dialog.forceWarning': 'A sessão ainda está aberta neste Harness. Excluir mesmo assim apaga o histórico e deixa a aba aberta inválida; feche a aba depois.',
      'dialog.forceConfirm': 'Excluir mesmo assim',
      'error.bad-request': 'O Host recusou a solicitação. Recarregue a página e tente novamente.',
      'error.session-live': 'A sessão está aberta ou em execução. Feche a aba dela e tente novamente.',
      'error.session-running': 'A sessão ainda tem um turno em execução. Aguarde ele terminar e tente novamente.',
      'error.session-not-archived': 'Arquive a sessão antes de excluí-la.',
      'error.unsupported-backend': 'Este Harness usa um backend de sessões que este plugin não consegue limpar (é necessário o backend JSONL padrão).',
      'error.unsafe-layout': 'Os arquivos da sessão não estão no formato esperado, então nada foi apagado.',
      'error.unavailable': 'Os serviços de armazenamento do Harness não estão disponíveis.',
      'error.delete-failed': 'A exclusão não terminou. Consulte o log do Harness para detalhes.',
      'error.generic': 'Não foi possível excluir a sessão.',
    }
    const es = {
      'menu.delete': 'Eliminar permanentemente',
      'dialog.title': '¿Eliminar esta sesión permanentemente?',
      'dialog.desc': '«{title}» y sus sesiones de subagente se eliminarán de este equipo. Esta acción no se puede deshacer.',
      'dialog.warning': 'Se eliminan el registro de la conversación, las referencias de la barra lateral y las proyecciones en caché. Los archivos creados en la carpeta del proyecto y los adjuntos enviados permanecen en el disco.',
      'dialog.cancel': 'Cancelar',
      'dialog.confirm': 'Eliminar permanentemente',
      'dialog.pending': 'Eliminando…',
      'dialog.close': 'Cerrar',
      'dialog.forceWarning': 'La sesión sigue abierta en este Harness. Eliminarla de todos modos borra el historial y deja esa pestaña abierta inservible; ciérrala después.',
      'dialog.forceConfirm': 'Eliminar de todos modos',
      'error.bad-request': 'El Host rechazó la solicitud. Vuelve a cargar la página e inténtalo de nuevo.',
      'error.session-live': 'La sesión está abierta o en ejecución. Cierra su pestaña e inténtalo de nuevo.',
      'error.session-running': 'La sesión todavía tiene un turno en ejecución. Espera a que termine e inténtalo de nuevo.',
      'error.session-not-archived': 'Archiva la sesión antes de eliminarla.',
      'error.unsupported-backend': 'Este Harness usa un backend de sesiones que este plugin no puede limpiar (se necesita el backend JSONL predeterminado).',
      'error.unsafe-layout': 'Los archivos de la sesión no tienen el formato esperado, así que no se eliminó nada.',
      'error.unavailable': 'Los servicios de almacenamiento del Harness no están disponibles.',
      'error.delete-failed': 'La eliminación no terminó. Revisa el registro del Harness para más detalles.',
      'error.generic': 'No se pudo eliminar la sesión.',
    }
    const zh = {
      'menu.delete': '永久删除',
      'dialog.title': '永久删除此会话？',
      'dialog.desc': '“{title}”及其子智能体会话将从这台电脑上删除，且无法恢复。',
      'dialog.warning': '会话记录、侧栏引用和缓存的投影数据都会被删除。会话在工作区中创建的文件和上传的附件仍保留在磁盘上。',
      'dialog.cancel': '取消',
      'dialog.confirm': '永久删除',
      'dialog.pending': '正在删除…',
      'dialog.close': '关闭',
      'dialog.forceWarning': '该会话仍在此 Harness 中打开。仍然删除会清除历史并使该标签页失效；之后请关闭该标签页。',
      'dialog.forceConfirm': '仍然删除',
      'error.bad-request': 'Host 拒绝了该请求。请刷新页面后重试。',
      'error.session-live': '该会话已打开或正在运行。请关闭其标签页后重试。',
      'error.session-running': '该会话仍有正在运行的回合。请等待其结束后重试。',
      'error.session-not-archived': '请先归档该会话，然后再删除。',
      'error.unsupported-backend': '此 Harness 使用的会话后端无法被本插件清理（需要默认的 JSONL 后端）。',
      'error.unsafe-layout': '已存储的会话文件不符合预期布局，因此未删除任何内容。',
      'error.unavailable': 'Harness 存储服务不可用。',
      'error.delete-failed': '删除未完成。请查看 Harness 日志了解详情。',
      'error.generic': '无法删除该会话。',
    }

    const STYLES = `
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
        width: min(420px, 100%);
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

    /** Trash glyph used by the Session menu entry. */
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
     * Tiny external store: the menu action writes the pending request and the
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

    return {
      inject: ['slots', 'locale', 'contextMenus', 'workspaces', 'sessions'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        const workspaces = ctx.get('workspaces')
        const sessions = ctx.get('sessions')
        const pending = createStore()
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
         * Confirmation dialog for one archived Session.
         * @param props - slot runtime and the bound locale seat.
         * @returns the dialog, or null while nothing is pending.
         */
        function ConfirmDialog(props) {
          const request = usePending(pending)
          const [error, setError] = React.useState(null)
          const [working, setWorking] = React.useState(false)
          const [needsForce, setNeedsForce] = React.useState(false)
          const cancelRef = React.useRef(null)
          const requestId = request === null ? null : request.sessionId
          const translate = props && props.t ? props.t : t

          React.useEffect(() => {
            if (requestId === null) return undefined
            setError(null)
            setWorking(false)
            setNeedsForce(false)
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
          }, [requestId])

          if (request === null) return null

          const close = () => { if (!working) pending.set(null) }
          const confirm = async () => {
            if (working) return
            setWorking(true)
            busy = true
            setError(null)
            try {
              const response = await fetch(DELETE_URL, {
                method: 'POST',
                headers: { 'content-type': 'application/json', accept: 'application/json' },
                cache: 'no-store',
                body: JSON.stringify({ sessionId: request.sessionId, force: needsForce }),
              })
              let body = null
              try { body = await response.json() } catch { body = null }
              if (!response.ok || body === null || body.ok !== true) {
                throw { code: body && body.code, message: body && body.message }
              }
              pending.set(null)
              try { await sessions?.refresh?.() } catch (refreshError) {
                console.warn('[dsh-session-cleaner] deleted the session but the list refresh failed:', refreshError)
              }
            } catch (failure) {
              if (failure instanceof Error) {
                setError(failure.message)
              } else if (failure?.code === 'session-live') {
                // The Session is still open in the Host: deleting it is legal
                // for an archived Session, but it invalidates that open tab.
                // Ask once more before crossing that line.
                setNeedsForce(true)
                setError(null)
              } else {
                setError(failureText(failure?.code, failure?.message, translate))
              }
            } finally {
              setWorking(false)
              busy = false
            }
          }

          const title = request.displayTitle || request.sessionId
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
          h('h2', { className: 'dsc-title', id: 'dsc-title' }, translate('dialog.title')),
          h('p', { className: 'dsc-text' }, translate('dialog.desc', { title })),
          h('p', { className: 'dsc-warning' }, translate('dialog.warning')),
          working && h('div', { className: 'dsc-status', role: 'status' }, translate('dialog.pending')),
          needsForce && h('p', { className: 'dsc-warning', role: 'alert' }, translate('dialog.forceWarning')),
          error !== null && h('div', { className: 'dsc-error', role: 'alert' }, error),
          h('div', { className: 'dsc-actions' },
            h('button', {
              ref: cancelRef, type: 'button', className: 'dsc-button', disabled: working,
              onClick: close,
            }, translate('dialog.cancel')),
            h('button', {
              type: 'button', className: 'dsc-button dsc-danger', disabled: working,
              onClick: () => { void confirm() },
            }, translate(needsForce ? 'dialog.forceConfirm' : 'dialog.confirm')))))
        }

        // The icon slot renders one glyph by key; the menu action names it.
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

        ctx.effect(() => ctx.contextMenus.register({
          id: 'dsh-session-cleaner.delete',
          target: 'session',
          order: 700,
          observe: () => [workspaces.list, ctx.locale],
          resolve: ({ sessionId, displayTitle }) => {
            if (!workspaces.list.getSnapshot().archivedSessionIds.includes(sessionId)) return []
            return [{
              id: 'dsh-session-cleaner.delete',
              label: t('menu.delete'),
              icon: { key: 'session-cleaner.trash' },
              danger: true,
              separatorBefore: true,
              run: () => { pending.set({ sessionId, displayTitle }) },
            }]
          },
        }), 'dsh-session-cleaner: session menu action')
      },
    }
  },
})
