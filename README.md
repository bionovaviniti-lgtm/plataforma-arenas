# Plataforma de Arenas — EsserCodeStudio

Sistema para vender a várias arenas de esportes de areia. Cada arena tem **seu subdomínio, sua logo, suas cores e seu painel**:

- **Torneios** de beach tennis, vôlei de areia e futevôlei: circuitos, etapas, grupos, sorteio de jogos, mata-mata, resultados, ranking e portal dos atletas.
- **Agendamento de quadras:** o cliente reserva pelo celular e a arena confirma; mensalistas, bloqueios e agenda do dia.
- **Cardápio com pedidos:** o cliente pede pelo celular (QR code na mesa ou quadra) e o bar acompanha no painel.
- **Caixa e relatório financeiro:** reservas, bar e lançamentos avulsos (mensalidades, aulas, day use, despesas) num só lugar, separados por forma de pagamento, com "a receber", fechamento do dia e exportação para Excel.
- **Lista de espera:** quem quer um horário ocupado entra na fila; se a reserva for cancelada, a fila é avisada (no portal e no painel, com mensagem pronta para o WhatsApp).
- **Mural "encontrar parceiro":** o atleta publica "procuro dupla para quinta às 19h" por nível ou categoria e quem se interessar chama no WhatsApp.
- **Painel master** (dono da plataforma): cria arenas, sobe logos, define plano, valor, vencimento, módulos e status, e entra no painel de qualquer arena para dar suporte.

```
sandwinner/
├── backend/     API REST — Node.js, Express, Prisma, PostgreSQL (JavaScript)
├── frontend/    Portal público, painel da arena e painel master — React + Vite + Tailwind
└── docs/API.md  Documentação das rotas
```

## Como funciona o multi-arena

- Todos os dados levam `arenaId`. O acesso ao banco passa por um filtro automático (`src/lib/tenant.js`): toda leitura, alteração e exclusão é restrita à arena da sessão, e toda criação grava a arena. Um id de outra arena simplesmente "não existe".
- A arena da requisição vem do subdomínio (`sandwinner.seudominio.com.br`), de um domínio próprio cadastrado, ou do cabeçalho `X-Arena` (desenvolvimento).
- O login de um usuário só funciona no endereço da própria arena, e o token de uma arena é recusado no endereço de outra.
- Arena **suspensa** ou **cancelada**: portal e painel bloqueados (o dono da plataforma continua entrando).
- **Módulos** (torneios, agendamento, cardápio) são ligados por arena: dá para vender planos diferentes.

## Perfis

| Perfil | Onde | O que faz |
|---|---|---|
| Dono da plataforma (SUPERADMIN) | Painel master | Arenas, logos, planos, vencimentos, módulos; entra em qualquer arena como suporte (fica registrado) |
| Administrador | Arena | Tudo da arena, inclusive usuários, quadras, cardápio, identidade visual e caixa (só ele exclui lançamentos e reabre caixa fechado) |
| Organizador | Arena | Torneios completos |
| Operador de resultados | Arena | Lança e corrige placares |
| Atendimento | Arena | Agenda de quadras, pedidos, lista de espera e caixa do dia; marca itens como esgotados |

## Estado atual

**Sistema completo: backend (159 testes automatizados) e frontend (44 verificações de ponta a ponta no navegador, sem erros).**

| Tela | Endereço | Quem usa |
|---|---|---|
| Portal da arena | `/` — início, `/ranking`, `/etapas`, `/reservar`, `/cardapio` | Atletas e clientes, sem login |
| Painel da arena | `/painel` | Equipe da arena (perfis abaixo) |
| Painel master | `/master` | Só você: arenas, logos, planos, vencimentos e "Entrar como suporte" |

## Requisitos

- Node.js 20 ou superior
- PostgreSQL 14 ou superior

## Instalação e execução local

```bash
cd backend
npm install
cp .env.example .env          # no Windows: copy .env.example .env
# edite o .env com a senha do seu PostgreSQL

npx prisma migrate dev        # cria as tabelas
npm run db:seed               # (opcional) dados de demonstração
npm run dev                   # API em http://localhost:3333
```

Em desenvolvimento, informe a arena pelo cabeçalho: `curl -H "X-Arena: sandwinner" http://localhost:3333/api/public/arena`.

Em outro terminal, o frontend:

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173 (repassa /api e /uploads para a API)
```

- Portal: `http://localhost:5173/?arena=sandwinner` (a arena escolhida fica salva no navegador; troque com `?arena=arena-demo`)
- Painel da arena: `http://localhost:5173/painel`
- Painel master: `http://localhost:5173/master`

Em produção a arena vem do subdomínio: defina `VITE_PLATFORM_DOMAIN=seudominio.com.br` no `frontend/.env` e `PLATFORM_DOMAIN` no `backend/.env`, rode `npm run build` e sirva a pasta `frontend/dist` pelo Nginx.

**Logo das arenas:** envie a versão para **fundo escuro** (PNG transparente). O portal, o painel, os QR codes e as artes para Instagram mostram a logo sobre a cor escura da arena.

### Dados de demonstração

`npm run db:seed` cria (somente em desenvolvimento), todos com a senha `admin12345`:

| Login | Onde |
|---|---|
| `master@plataforma.local` | Painel master |
| `admin@arena.local`, `resultados@arena.local`, `atendimento@arena.local` | Arena **sandwinner** |
| `admin@arenademo.local` | Arena **arena-demo** (em teste) |

A arena Sand Winner vem com circuito, 40 atletas fictícios ("Atleta Demo"), etapas jogadas e homologadas, 3 quadras com horários e um cardápio.

Para zerar o banco: `npx prisma migrate reset`.

## Testes

```bash
npm test     # algoritmos: grupos, confrontos, rodízio, classificação, mata-mata, pontuação, ranking, placar por esporte, agenda e fuso horário
```

Testes de integração (precisam de um banco de teste; o nome deve terminar em `_test` porque o teste apaga os dados):

```bash
createdb plataforma_test
DATABASE_URL=postgresql://postgres:SENHA@localhost:5432/plataforma_test npx prisma migrate deploy
TEST_DATABASE_URL=postgresql://postgres:SENHA@localhost:5432/plataforma_test npm test
npm run test:coverage   # cobertura (com TEST_DATABASE_URL definido)
```

### O que foi verificado

| Área | Verificação |
|---|---|
| Isolamento entre arenas | Uma arena não lê, altera, exclui nem lança resultado em dados de outra, mesmo sabendo os ids; não liga categorias, temporadas ou circuitos de outra; portal público de cada arena só mostra os próprios dados; pedido ou reserva com item/quadra de outra arena é recusado; token de uma arena recusado no endereço de outra; login respeita o subdomínio |
| Painel master | Só o dono acessa; cria arena com administrador; subdomínio único, válido e não reservado; entrar como suporte (age como admin, registrado como "[suporte]", não troca senhas); suspender bloqueia painel e portal; registrar pagamento reativa e avança o vencimento; módulos não contratados bloqueados |
| Logos e imagens | Aceita PNG/JPG/WEBP conferindo o conteúdo; recusa SVG (risco de script) e arquivos acima de 3 MB; sem acesso a arquivos fora da pasta |
| Segurança | Sem login, token falso ou adulterado, usuário desativado, permissões dos 5 perfis, senha nunca devolvida, limite de tentativas de login, arena não cria usuário dono da plataforma |
| Agendamento | Horários livres sem dados de outros clientes; preço calculado no servidor; **5 clientes no mesmo horário ao mesmo tempo → só 1 consegue**; antecedência mínima, janela máxima, horário fora da grade, horários em sequência, esporte da quadra, limite por telefone; cancelamento pelo código e prazo; confirmação, falta, conclusão; mensalista com aviso de conflito e cancelamento da série; bloqueio de quadra avisa reservas afetadas |
| Cardápio | Só itens disponíveis no portal; total calculado no servidor (valor enviado é ignorado); **20 pedidos simultâneos → 20 números diferentes**; preço alterado depois não muda pedidos antigos; item esgotado; pedidos desligados; fluxo do bar; pagamento; atendente só marca esgotado |
| Torneios | Tudo da versão anterior (formatos, concorrência, correções, homologação, ranking, exportações) + placar por esporte: beach tennis por games (6-4, 7-6, super tie-break), vôlei de areia melhor de 3 até 21/15 com 2 de vantagem, futevôlei até 18 |
| Navegador (Chrome, computador e celular) | Master: login, logo, contatos, criar arena com administrador, entrar como suporte em nova aba. Portal: início, ranking com pódio, etapas, grupos, mata-mata, classificação final, página do atleta, story baixado em PNG, reserva de 2 horários seguidos, pedido pelo QR da mesa com acompanhamento. Painel: as 19 telas, confirmar reserva (cliente passa a ver "confirmada"), pedido indo de novo → em preparo → pronto → pago, lançar placar, salvar configurações. Atendente no celular. Nenhum erro no console |
| Caixa | Reserva e pedido entram no caixa pelo dia do recebimento (não pelo dia do jogo), com a forma de pagamento; receber de novo não muda a data; cancelado sai do caixa e não pode ser recebido; mensalidades, aulas, day use e despesas com categoria certa; dinheiro esperado na gaveta; "a receber" com reservas confirmadas sem pagamento; fechamento do dia com diferença e trava de lançamentos (só o admin reabre); planilha com Resumo, Movimentos, A receber e Fechamentos; só admin e atendimento acessam; isolado por arena |
| Lista de espera | Só entra quem quer horário ocupado; posição por ordem de chegada; sem duplicar; limite de 3 filas por telefone; cancelamento pelo cliente, pela arena, de horário fixo ou bloqueio removido avisa toda a fila; quem reserva sai da fila; horário passado expira; dados de quem espera nunca aparecem no portal |
| Mural de parceiros | Publicação só com autorização para mostrar o WhatsApp; data passada ou a mais de 30 dias recusada; até 3 anúncios abertos por telefone; filtros por esporte, nível e dia; quem publicou encerra pelo código; a arena modera; cada arena tem o próprio mural |
| Desempenho | Etapa com 64 duplas: 96 partidas geradas em 0,3 s; cada placar em ~20 ms |

## Produção (VPS)

1. **DNS:** crie um registro curinga `*.seudominio.com.br` apontando para a VPS (além de `seudominio.com.br`).
2. **HTTPS:** certificado curinga do Let's Encrypt (`certbot` com validação por DNS) para `*.seudominio.com.br`.
3. **Nginx:** `server_name .seudominio.com.br;` servindo o frontend e repassando `/api` e `/uploads` para a API (mantendo o cabeçalho `Host`). Domínios próprios de arenas entram como `server_name` adicionais.
4. **API:** `NODE_ENV=production`, `JWT_SECRET` aleatório de 32+ caracteres, `PLATFORM_DOMAIN=seudominio.com.br`, `npx prisma migrate deploy` e `npm start` com PM2.
5. **Backup:** banco (`pg_dump` diário) e a pasta `uploads/`.
6. **Atualizações:** depois de enviar uma versão nova, rode `npx prisma migrate deploy` (aplica só as migrações novas, sem apagar dados) e reinicie a API. A migração do caixa marca o que já estava pago com a data da última alteração, para entrar no relatório.
7. Nunca rode o seed em produção (ele se recusa com `NODE_ENV=production`). Crie o dono da plataforma uma vez com um script ou direto no banco.

## Decisões técnicas

- **Multi-arena num banco só**, com `arenaId` em todas as tabelas e filtro automático: mais simples de manter e de fazer backup do que um banco por arena.
- **Prisma com driver `pg`** (`engineType = "client"`): sem binário nativo no servidor.
- **bcryptjs**: mesma criptografia bcrypt, sem compilação nativa.
- **Regras em `src/domain/`**: funções puras cobertas por testes (grupos, rodízio, mata-mata, pontuação, ranking, placar por esporte, agenda e fuso horário).
- **Operações críticas em transação com trava**: grupos, mata-mata, placares, reservas e numeração de pedidos nunca duplicam, mesmo com cliques simultâneos.
- **Datas no fuso da arena** (padrão `America/Sao_Paulo`), gravadas em UTC.
- **Valores em centavos** (inteiros), sem erro de arredondamento.
