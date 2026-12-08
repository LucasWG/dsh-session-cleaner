# 🧹 DSH Session Cleaner

**Exclua de verdade sessões e workspaces do DeepSeek Harness — uma, várias ou o workspace inteiro.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.2.x-4b6bfb)](https://github.com/deepseek-ai/deepseek-harness)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#contribuindo)
[![tests](https://github.com/LucasWG/dsh-session-cleaner/actions/workflows/ci.yml/badge.svg)](https://github.com/LucasWG/dsh-session-cleaner/actions/workflows/ci.yml)

O Harness só sabe *arquivar* uma conversa: o histórico continua no disco. E
excluir um **Workspace** só remove o cadastro — as sessões dele viram linhas
órfãs em “Desagrupado”. Este plugin adiciona o que falta:

- 🗑️ **Excluir permanentemente** qualquer sessão, arquivada ou não.
- 🧹 **Gerenciar sessões**: selecionar várias e excluir todas de uma vez.
- 📁 **Excluir Workspace e sessões**: apaga o workspace e todas as conversas
  dele, sem tocar na pasta do projeto.

Tudo com confirmação, limpeza de referências e recuperação impossível — como
uma exclusão de verdade deve ser.

[English](#english) · [Instalação](#instalação) · [Como usar](#como-usar) · [O que é apagado](#o-que-é-apagado) · [Licença](#licença)

---

## Por que existe

Uma sessão arquivada some da barra lateral, mas continua em
`~/.dsh/sessions/` com todo o histórico, e continua referenciada em
`~/.dsh/storages/workspace.json`, no cache de projeções e no índice de busca.
Excluir um Workspace só apaga o registro: as sessões ficam em “Desagrupado” e
os arquivos continuam ocupando espaço.

O plugin não altera nenhum pacote do Harness. Ele usa apenas os serviços
públicos do Host (`sessionPersistence`, `workspaceRegistry`, `sessions`) e rotas
autenticadas próprias.

> O Harness guarda as sessões **neste computador**; ele não sincroniza
> conversas com a nuvem da DeepSeek. “Apagar do PC” e “apagar do Harness” são a
> mesma operação. O histórico do site `chat.deepseek.com` é outra conta e não é
> afetado.

## Instalação

Requisitos:

- DeepSeek Harness com o backend de sessões **JSONL** (o padrão do produto).
- Gerenciador de plugins disponível (DSH 0.2.x).

```bash
git clone https://github.com/LucasWG/dsh-session-cleaner.git
```

Instale pelo caminho absoluto da pasta — não copie arquivos para dentro do
perfil:

```
plugin_manager { action: "install_bundle", target: "/caminho/para/dsh-session-cleaner" }
```

Ou, na interface: **Plug-ins → Instalar bundle → selecione esta pasta**.

Depois de instalar (ou atualizar), **reinicie o Harness uma vez**: o Host guarda
o bundle de plugins em memória, então a versão nova da interface só entra no
próximo start. Para remover o plugin:

```
plugin_manager { action: "remove_bundle", target: "dsh-session-cleaner" }
```

### Configuração

Funciona sem configuração. Se o seu perfil guarda o cache de projeções fora do
padrão:

| Campo | Padrão | Efeito |
|---|---|---|
| `projectionCacheRoot` | `$DSH_HOME/storages/session_projcache` (ou `~/.dsh/storages/session_projcache`) | Raiz do cache cujos registros por sessão serão apagados |

```yaml
- id: dsh-session-cleaner
  config:
    projectionCacheRoot: /caminho/para/storages/session_projcache
```

## Como usar

### Uma sessão (qualquer uma)

No menu `…` da sessão — arquivada ou não — escolha **Excluir permanentemente** e
confirme. Se a sessão não estiver arquivada, o plugin a arquiva antes de apagar:
é isso que impede um turno novo de começar contra um log removido.

### Várias sessões de uma vez

Abra o menu `…` de qualquer sessão e escolha **Excluir várias sessões…**. O
diálogo lista as sessões com caixas de seleção, filtro **Arquivadas / Todas**, **Selecionar
todas** e a contagem. Selecione o que não quer mais, clique em **Excluir N
sessão(ões)…** e confirme.

```
┌──────────────────────────────────────────────────────────┐
│ Gerenciar sessões                                    ×   │
│ Selecione as conversas que deseja excluir permanentemente.│
│                                                          │
│ (Arquivadas) (Todas)   Selecionar todas   Limpar   3 de 12│
│ ┌──────────────────────────────────────────────────────┐ │
│ │ ☑ Criar aimbot com REA        Desagrupado · Arquivada│ │
│ │ ☑ Invadir site Talismã        REAX                   │ │
│ │ ☐ Steam não está abrindo      MobileAuth             │ │
│ └──────────────────────────────────────────────────────┘ │
│                          [ Cancelar ] [ Excluir 2 … ]    │
└──────────────────────────────────────────────────────────┘
```

### Um Workspace inteiro

No menu `…` do workspace, escolha **Excluir espaço de trabalho e sessões…** e
confirme. O plugin apaga todas as sessões daquele workspace (incluindo os
subagentes) e remove o cadastro do workspace. **A pasta do projeto, os arquivos
e os anexos não são tocados.**

## O que é apagado

| Dado | Destino |
|---|---|
| Log da conversa (todas as gerações de formato) | **apagado** de `~/.dsh/sessions/` |
| Sessões de subagente ligadas a ela | **apagadas** junto |
| Referências na barra lateral (Workspace, arquivadas, fixadas) | **removidas** |
| Cache de projeções (título, metas, estatísticas) | **removido** |
| Índice de busca | reconciliado na próxima leitura |
| Cadastro do Workspace (na exclusão de workspace) | **removido** |
| Anexos e imagens enviados | **mantidos** (compartilhados entre conversas) |
| Arquivos criados nas pastas dos projetos | **mantidos** |
| Saídas grandes temporárias (*spill*) | mantidas até a limpeza automática do Harness |
| Dados já enviados a telemetria/feedback | fora do alcance do plugin |

> ⚠️ **Não há lixeira.** Depois de confirmar, o histórico não pode ser
> recuperado. Faça backup de `~/.dsh/` antes de limpezas grandes.

### O que *não* é apagado junto

- **Forks** e **conversas laterais**: são conversas independentes.
- **A pasta do Workspace** e qualquer arquivo que a conversa tenha criado nela.
- **Anexos**: o armazenamento é endereçado por conteúdo e pode ser
  compartilhado com outras conversas.

## Segurança e comportamento

- Toda sessão é **arquivada automaticamente** antes da exclusão. O portão de
  arquivamento impede novos turnos, então um agente não escreve num log
  removido.
- **Turno em execução** ou **trabalho em andamento** (job/agendamento) recusa a
  exclusão. O plugin nunca interrompe trabalho por conta própria.
- Antes de apagar, o Host confere se o diretório é realmente uma pasta de
  sessão do backend JSONL (apenas `session.vN.jsonl[.zstd]` e `session.lock`).
  Qualquer arquivo inesperado cancela a operação inteira.
- Sessões que o Host ainda mantém na memória depois de excluídas são **ocultadas
  na interface na hora**; some de vez da lista do Host no próximo start.
  Sessões-fantasma antigas (log já removido, linha ainda visível) também são
  ocultadas automaticamente.
- As rotas usam a mesma autenticação de sessão das rotas `/api`
  (`auth: 'required'`).
- Backends sem arquivo por sessão (SQLite) são recusados com mensagem clara, em
  vez de um “quase delete”.

## Solução de problemas

| Sintoma | Causa provável |
|---|---|
| **Excluir várias sessões…** não aparece no menu | O bundle não carregou; reinicie o Harness e recarregue a página. |
| A linha some e volta no próximo start | O log foi apagado e o Host antigo ainda a tinha em memória; é só até reiniciar. |
| “A sessão ainda tem um turno em execução” | Espere o turno terminar; o plugin nunca interrompe trabalho. |
| “A sessão ainda tem trabalho em andamento” | Pare o job ou a tarefa agendada antes de excluir. |
| “Este Harness usa um backend…” | O perfil usa `session-persistence-sqlite`; o plugin só limpa o backend JSONL. |
| “Os arquivos da sessão não estão no formato esperado” | A pasta contém arquivos que o plugin não reconhece; nada foi apagado. |

## Perguntas frequentes

**Isso apaga a conversa do site da DeepSeek?**
Não. O Harness é local; o plugin remove os arquivos e referências deste
computador.

**Por que a opção aparece em qualquer sessão se só arquivadas são seguras?**
Porque o plugin arquiva automaticamente antes de excluir. Você não precisa
executar dois passos.

**Consigo recuperar depois?**
Não há lixeira. Só restaure um backup de `~/.dsh/` se tiver um.

**Meus anexos e arquivos do projeto somem?**
Não. Anexos são endereçados por conteúdo e podem ser compartilhados; arquivos
do projeto pertencem a você, não ao log da conversa.

**Funciona no Windows/macOS?**
O código usa apenas APIs do Node. A remoção de um diretório com arquivo aberto
pode falhar no Windows (erro `delete-failed`, nada é perdido); reinicie o
Harness e tente de novo. Testado em Linux com o DSH `0.2.3-alpha.3`.

## Como funciona

```
cliente (menus + gerenciador)            host (plugin)
        │                                    │
        │ POST /plugins/dsh-session-cleaner/delete
        │ POST /plugins/dsh-session-cleaner/delete-workspace
        │ POST /plugins/dsh-session-cleaner/delete-many
        ├───────────────────────────────────▶│ valida: turno rodando? trabalho ativo?
        │                                    │ arquiva o que faltar
        │                                    │ valida diretórios do backend JSONL
        │                                    │ apaga logs (subagentes primeiro)
        │                                    │ remove referências + cache
        │◀───────────────────────────────────┤ {ok, hiddenIds, …}
        │ oculta linhas + sessions.refresh() │
```

| Arquivo | Papel |
|---|---|
| `index.js` | Metade Host: validação, exclusão em lote, workspace e rotas autenticadas |
| `client.js` | Metade Client: menus, gerenciador, diálogos e ocultação de fantasmas |
| `cordis.patch.yml` | Insere a linha do plugin no perfil |
| `locale/*.json` | Título e descrição na página Plug-ins (en, pt, es, zh) |
| `test/index.test.js` | Testes do Host (`node --test`) |

## Limitações

- Requer o backend JSONL. O backend SQLite não expõe um artefato por sessão.
- Anexos e arquivos do projeto não são removidos; veja a tabela acima.
- A pasta do workspace nunca é apagada, por segurança.
- Sessões vivas continuam na memória do Host até o próximo start; a interface
  as oculta imediatamente, mas a lista interna só é corrigida ao reiniciar.

## Contribuindo

Pull requests são bem-vindos! Sem build, só JavaScript:

```bash
node --test test/index.test.js
```

Ideias: suporte ao backend SQLite, remoção de anexos órfãos com contagem de
referências, mais idiomas, exclusão agendada.

## Licença

[MIT](LICENSE) © 2026 LucasWG. Use, modifique, redistribua e contribua livremente.

---

## English

**DSH Session Cleaner** permanently deletes DeepSeek Harness sessions and
workspaces that the product itself can only archive or unregister.

It adds **Delete permanently** to every session menu (any session, archived or
not), **Delete Workspace and sessions** to every workspace menu, and a bulk
manager (from any session menu) to select and delete several sessions at once.
Before deleting, the Host archives the session (so no new turn can start), then
removes the JSONL log directories (including subagent sessions), the
projection-cache records, and every sidebar reference. Project folders,
attachments, and files created by the conversation are kept. Running turns and
background work are refused; sessions the running Host still holds in memory
are hidden immediately and disappear from its list on the next start. Requires
the default JSONL session backend. There is no undo. Licensed under MIT;
issues and pull requests are welcome.
