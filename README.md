# claude-switch

CLI para alternar entre várias contas do Claude Code.

O Claude Code não tem troca de perfil nativa. O caminho documentado é a variável
`CLAUDE_CONFIG_DIR`: cada diretório de configuração tem o próprio login, settings e
histórico de sessões, e no macOS cada diretório usa uma entrada separada do Keychain.
O `claude-switch` gerencia esses diretórios para você.

Referência: [Log in with multiple accounts](https://code.claude.com/docs/en/authentication).

## Instalação

Requer Node.js 20 ou superior e o Claude Code instalado.

```bash
npm install -g github:KalebeOliveira/claude-switch
```

Isso instala os comandos `claude-switch` e `ccs` (atalho). Não há etapa de build nem
dependências de runtime.

Para testar sem instalar:

```bash
npx github:KalebeOliveira/claude-switch list
```

Para atualizar, rode o mesmo `npm install -g` de novo. Para remover:
`npm uninstall -g claude-switch`.

## Uso rápido

```bash
# cria o perfil e compartilha CLAUDE.md, skills, agents e commands do ~/.claude
ccs add work --share defaults

# primeira execução: faça o login com a segunda conta
ccs run work

# confere qual conta está em cada perfil
ccs list
```

```
* default  voce@pessoal.com (Pessoal)   /Users/voce/.claude
  work     voce@empresa.com (Empresa)   /Users/voce/.claude-switch/profiles/work
```

O perfil `default` é o `~/.claude` que o Claude Code já usa. Ele continua funcionando
com o comando `claude` normal e não é alterado.

## Comandos

| Comando | O que faz |
| --- | --- |
| `ccs add <nome> [--dir <caminho>] [--share <itens>]` | Cria um perfil. |
| `ccs list` | Lista os perfis e a conta logada em cada um. `*` marca o perfil do shell atual. |
| `ccs run <nome> [args...]` | Abre o Claude Code no perfil. Os argumentos extras vão para o `claude`. |
| `ccs link <nome> <item...>` | Cria symlinks de itens do `~/.claude` no perfil. |
| `ccs env <nome>` | Imprime a linha de shell que seleciona o perfil. |
| `ccs aliases` | Imprime aliases `claude-<nome>` para todos os perfis. |
| `ccs current` | Mostra o perfil selecionado no shell atual. |
| `ccs remove <nome> [--purge]` | Esquece o perfil. Com `--purge`, apaga também o diretório. |

### Aliases no shell

Para ter `claude-work`, `claude-pessoal` etc. em todo terminal, adicione ao `~/.zshrc`:

```bash
eval "$(claude-switch aliases)"
```

### Trocar o perfil do shell atual

```bash
eval "$(ccs env work)"      # daqui em diante, `claude` usa o perfil work
eval "$(ccs env default)"   # volta para o ~/.claude
```

## Compartilhando configuração

Um perfil novo começa vazio: sem `CLAUDE.md` global, skills, agents ou commands.
Use `--share` ou `ccs link` para criar symlinks a partir do `~/.claude`:

```bash
ccs link work CLAUDE.md skills keybindings.json
ccs link work defaults        # CLAUDE.md, skills, agents, commands
```

O `link` nunca sobrescreve: se o item já existe no perfil, ele é pulado.

Evite compartilhar `settings.json` se as contas precisam de permissões, hooks ou
servidores MCP diferentes. Hooks com caminho fixo `~/.claude/...` continuam apontando
para o diretório do perfil `default`.

## Limitações

- O app desktop e as sessões na nuvem não leem `CLAUDE_CONFIG_DIR`. Isto vale só para o
  Claude Code no terminal.
- `ccs remove --purge` apaga o diretório, mas não a credencial. Rode `/logout` dentro do
  perfil antes de removê-lo para revogar o login.
- O login de Console sem API key fica fora do diretório de configuração e não é isolado
  por perfil.

## Desenvolvimento

O código é JavaScript puro (ES modules) com tipos em JSDoc, então roda direto do
repositório, sem compilar.

```bash
git clone git@github.com:KalebeOliveira/claude-switch.git
cd claude-switch
npm install         # só dependências de desenvolvimento
npm link            # usa a sua cópia local como `claude-switch` e `ccs`
npm test            # roda os testes
npm run typecheck   # checa os tipos JSDoc com o TypeScript
```

Variáveis úteis: `CLAUDE_SWITCH_HOME` (onde ficam os perfis, padrão `~/.claude-switch`)
e `CLAUDE_SWITCH_BIN` (executável do Claude Code, padrão `claude`).

## Licença

MIT
