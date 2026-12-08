# 🧹 DSH Session Cleaner

**Exclua de verdade as sessões arquivadas do DeepSeek Harness.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.2.x-4b6bfb)](https://github.com/deepseek-ai/deepseek-harness)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#contribuindo)
[![tests](https://github.com/LucasWG/dsh-session-cleaner/actions/workflows/ci.yml/badge.svg)](https://github.com/LucasWG/dsh-session-cleaner/actions/workflows/ci.yml)

O Harness só sabe *arquivar* uma conversa: o histórico continua ocupando espaço no
disco para sempre. Este plugin adiciona a opção que faltava — **Excluir
permanentemente** — no menu de qualquer sessão arquivada, com confirmação e
limpeza completa dos dados.

[English](#english) · [Instalação](#instalação) · [Como usar](#como-usar) · [O que é apagado](#o-que-é-apagado) · [Licença](#licença)

---

## Por que existe

Uma sessão arquivada some da barra lateral, mas continua em
`~/.dsh/sessions/` com todo o histórico, e continua referenciada em
`~/.dsh/storages/workspace.json`, no cache de projeções e no índice de busca.
Em instalações com muitos meses de uso isso vira centenas de megabytes de
conversas que você já decidiu não querer mais.

O plugin não altera nenhum pacote do Harness. Ele usa apenas os serviços
públicos do Host (`sessionPersistence`, `workspaceRegistry`, `sessions`) e uma
rota autenticada própria.

> O Harness guarda as sessões **neste computador**; ele não sincroniza
> conversas com a nuvem da DeepSeek. Por isso "apagar do PC" e "apagar do
> Harness" são a mesma operação — e é exatamente isso que o plugin faz. O
> histórico do site `chat.deepseek.com` é outra conta e não é afetado.

## Instalação

Requisitos:

- DeepSeek Harness com o backend de sessões **JSONL** (o padrão que acompanha o
  produto).
- Gerenciador de plugins disponível (DSH 0.2.x).

Instale pelo caminho absoluto da pasta — não copie arquivos para dentro do
perfil:

```bash
git clone https://github.com/LucasWG/dsh-session-cleaner.git
```

```
plugin_manager { action: "install_bundle", target: "/caminho/para/dsh-session-cleaner" }
```

Ou, na interface: **Plug-ins → Instalar bundle → selecione esta pasta**.

A interface recarrega sozinha; se o item de menu ainda não aparecer, atualize a
página (F5).

Para desinstalar:

```
plugin_manager { action: "remove_bundle", target: "dsh-session-cleaner" }
```

### Configuração

O plugin funciona sem configuração. Se o seu perfil guarda o cache de projeções
fora do padrão, aponte o diretório no `config` da linha do Loader:

| Campo | Padrão | Efeito |
|---|---|---|
| `projectionCacheRoot` | `$DSH_HOME/storages/session_projcache` (ou `~/.dsh/storages/session_projcache`) | Raiz do cache de projeções cujos registros por sessão serão apagados |

```yaml
- id: dsh-session-cleaner
  config:
    projectionCacheRoot: /caminho/para/storages/session_projcache
```

## Como usar

1. **Arquive** a conversa que não quer mais (menu `…` → *Archive session*).
2. Na barra lateral, abra **Ver opções** e escolha **Somente arquivado** (ou
   *Todas as conversas (mostrar arquivadas)*).
3. No menu `…` da sessão, escolha **Excluir permanentemente**.
4. Leia o aviso e confirme em **Excluir permanentemente**.

```
┌─────────────────────────────────────────────┐
│ Excluir esta sessão permanentemente?        │
│                                             │
│ “Revisão do deploy” e suas sessões de       │
│ subagente serão removidas deste computador.  │
│ Não é possível desfazer.                    │
│                                             │
│ ┌─────────────────────────────────────────┐ │
│ │ O histórico, as referências na barra    │ │
│ │ lateral e as projeções em cache são     │ │
│ │ apagados. Arquivos do projeto e anexos  │ │
│ │ permanecem no disco.                    │ │
│ └─────────────────────────────────────────┘ │
│                     [ Cancelar ] [ Excluir ]│
└─────────────────────────────────────────────┘
```

O item só aparece para sessões **arquivadas**. Se a sessão ainda estiver aberta
no Harness em execução, o diálogo pede uma segunda confirmação
(**Excluir mesmo assim**): a sessão arquivada não pode iniciar turnos, então o
log não é reescrito — mas a aba aberta fica inválida e deve ser fechada. Um
turno em execução nunca é interrompido: nesse caso o plugin recusa.

## O que é apagado

| Dado | Destino |
|---|---|
| Log da conversa (todas as gerações de formato) | **apagado** de `~/.dsh/sessions/` |
| Sessões de subagente ligadas a ela | **apagadas** junto |
| Referências na barra lateral (Workspace, arquivadas, fixadas) | **removidas** |
| Cache de projeções (título, metas, estatísticas) | **removido** |
| Índice de busca | reconciliado na próxima leitura |
| Anexos e imagens enviados | **mantidos** (são compartilhados entre conversas) |
| Arquivos criados na pasta do projeto | **mantidos** |
| Saídas grandes temporárias (*spill*) | mantidas até a limpeza automática do Harness |
| Dados já enviados a telemetria/feedback | fora do alcance do plugin |

> ⚠️ **Não há lixeira.** Depois de confirmar, o histórico não pode ser
> recuperado. Faça backup de `~/.dsh/` antes de limpezas grandes.

### O que *não* é apagado junto

- **Forks** e **conversas laterais** da sessão: são conversas independentes e
  continuam válidas.
- **A pasta do Workspace** e qualquer arquivo que a conversa tenha criado nela.
- **Anexos**: o armazenamento é endereçado por conteúdo e pode ser
  compartilhado com outras conversas.

## Segurança

- Só aceita sessões **arquivadas**. Uma sessão ainda aberta exige uma segunda
  confirmação; um turno em execução sempre bloqueia a exclusão.
- Antes de apagar, o Host confere se o diretório é realmente uma pasta de
  sessão do backend JSONL (apenas `session.vN.jsonl[.zstd]` e `session.lock`).
  Qualquer arquivo inesperado cancela a operação inteira.
- A rota usa a mesma autenticação de sessão das rotas `/api` do Harness
  (`auth: 'required'`).
- Backends sem arquivo por sessão (SQLite) são recusados com uma mensagem
  clara, em vez de um "quase delete".

## Solução de problemas

| Sintoma | Causa provável |
|---|---|
| O item não aparece | A sessão não está arquivada, ou o bundle não carregou (atualize com F5). |
| O diálogo pede "Excluir mesmo assim" | A sessão ainda está aberta no Host. Confirme de novo e feche a aba depois. |
| "A sessão ainda tem um turno em execução" | Espere o turno terminar; o plugin nunca interrompe trabalho. |
| "Este Harness usa um backend…" | O perfil usa `session-persistence-sqlite`; o plugin só limpa o backend JSONL. |
| "Os arquivos da sessão não estão no formato esperado" | A pasta contém arquivos que o plugin não reconhece; nada foi apagado. |
| A linha continua na lista | Recarregue a página; a lista é atualizada no Host, mas um cliente muito antigo pode manter o cache. |

Os avisos do Host aparecem no log do processo que roda o `dsh`.

## Perguntas frequentes

**Isso apaga a conversa do site da DeepSeek?**
Não. O Harness é local; o plugin remove os arquivos e referências deste
computador. O histórico do site é uma conta separada.

**Por que preciso arquivar antes?**
Arquivar é o único estado em que o Harness garante que a sessão não vai iniciar
turnos. É a barreira que impede um agente de escrever num log removido.

**Consigo recuperar depois?**
Não há lixeira. Só restaure um backup de `~/.dsh/` se tiver um.

**Meus anexos e arquivos do projeto somem?**
Não. Anexos são endereçados por conteúdo e podem ser compartilhados; arquivos
do projeto pertencem a você, não ao log da conversa.

**Funciona no Windows/macOS?**
O código usa apenas APIs do Node. A remoção de um diretório com arquivo aberto
pode falhar no Windows (erro `delete-failed`, nada é perdido); feche a aba ou
reinicie o Harness e tente de novo. Foi testado em Linux com o DSH
`0.2.3-alpha.3`.

## Como funciona

```
cliente (menu + diálogo)          host (plugin)
        │                              │
        │ POST /plugins/dsh-session-cleaner/delete
        │ {sessionId}                  │
        ├─────────────────────────────▶│ valida: arquivada? fechada?
        │                              │ valida: diretório é do backend JSONL?
        │                              │ apaga o diretório (filhos primeiro)
        │                              │ remove referências + cache
        │◀─────────────────────────────┤ {ok, removedSessions, …}
        │ sessions.refresh()           │
```

Arquivos:

| Arquivo | Papel |
|---|---|
| `index.js` | Metade Host: validação, remoção e rota autenticada |
| `client.js` | Metade Client: item de menu, ícone e diálogo de confirmação |
| `cordis.patch.yml` | Insere a linha do plugin no perfil |
| `locale/*.json` | Título e descrição na página Plug-ins (en, pt, es, zh) |
| `test/index.test.js` | Testes do Host (`node --test`) |

## Limitações

- Requer o backend JSONL. O backend SQLite não expõe um artefato por sessão,
  então o plugin prefere recusar a apagar às cegas.
- Anexos e arquivos do projeto não são removidos; veja a tabela acima.
- O cache de projeções em memória só é descartado no próximo reinício do
  Host; a linha some da interface imediatamente, mas o valor pode continuar
  residente até lá.
- Não há exclusão em massa na interface. Para muitas sessões, repita o menu de
  cada uma (ou abra uma issue pedindo a seleção múltipla 💡).

## Contribuindo

Pull requests são bem-vindos! Este projeto usa apenas JavaScript, sem build:

```bash
node --test test/index.test.js
```

Ideias de contribuição:

- Seleção múltipla / "excluir todas as arquivadas".
- Suporte ao backend SQLite (via API de persistência ou contribuição upstream).
- Mais idiomas na interface.
- Remoção de anexos órfãos com contagem de referências.

## Licença

[MIT](LICENSE) © 2026 LucasWG. Use, modifique, redistribua e contribua livremente.

---

## English

**DSH Session Cleaner** permanently deletes archived DeepSeek Harness sessions
that the product itself can only archive.

The Harness hides an archived session from the sidebar but keeps its full log
under `~/.dsh/sessions/`, plus references in `~/.dsh/storages/workspace.json`
and the projection cache. This plugin adds a **Delete permanently** row to the
menu of every archived session and removes the log directory (including all
format generations), subagent sessions, sidebar references, and the cached
projections.

**Install** the folder by absolute path with the plugin manager
(`plugin_manager { action: "install_bundle", target: "/path/to/dsh-session-cleaner" }`),
archive the session, open it from the archived filter, and choose **Delete
permanently**. Only archived sessions are accepted; one that is still open in
the running Harness needs a second confirmation, and a running turn is never
interrupted. Forks, side conversations, uploaded attachments, and project files
are kept. Requires the default JSONL session backend; there is no undo.

Licensed under MIT. Issues and pull requests are welcome.
