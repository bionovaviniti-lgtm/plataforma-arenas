# API REST — Plataforma de Arenas

Base: `http://localhost:3333/api`

- Respostas em JSON. Erros sempre no formato `{ "error": { "message", "code", "details" } }`.
- **Arena da requisição:** subdomínio (`<slug>.PLATFORM_DOMAIN`), domínio próprio cadastrado ou cabeçalho `X-Arena: <slug>`.
- `/api/public/*`: portal da arena, sem login (exige arena ativa).
- `/api/admin/*`: painel da arena, com `Authorization: Bearer <token>`. A arena vem do token; o token é recusado no endereço de outra arena (`WRONG_ARENA`).
- `/api/platform/*`: painel master, só para o dono da plataforma.
- Perfis da arena: **ADMIN** (tudo), **ORGANIZER** (torneios), **RESULTS_OPERATOR** (placares), **ATTENDANT** (agenda e pedidos).
- Módulos por arena: `tournaments`, `bookings`, `menu`. Rota de módulo desligado responde 403 `MODULE_DISABLED`.
- Toda ação administrativa relevante fica registrada em `/api/admin/audit-logs` (ações de suporte com o prefixo "[suporte]").
- Valores em centavos; datas `AAAA-MM-DD` e horários `HH:MM` no fuso da arena.

## Autenticação

| Método | Rota | Descrição |
|---|---|---|
| POST | `/auth/login` | `{ email, password }` → `{ token, user, arena }`. No endereço de uma arena só entram usuários dela. Limite de 20 tentativas a cada 15 min. |
| GET | `/auth/me` | Usuário e arena da sessão (nome, logo, cores, módulos, esportes). |
| PUT | `/auth/me/password` | `{ currentPassword, newPassword }` |

## Cadastros (admin)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/admin/dashboard` | Indicadores do painel e últimas atividades. |
| GET/POST/PUT | `/admin/users`, `/admin/users/:id` | Usuários do painel (somente ADMIN). |
| GET/PUT | `/admin/settings` | Identidade da arena (nome, logo, cores, Instagram, WhatsApp, endereço) e regras de agendamento e pedidos. Plano, status e módulos só no painel master. |
| POST | `/admin/uploads` | Envio de imagem (campo `file`; PNG/JPG/WEBP até 3 MB) → `{ url }`. |
| GET/POST/PUT | `/admin/seasons`, `/admin/seasons/:id` | Temporadas. |
| GET/POST/PUT/DELETE | `/admin/circuits`, `/admin/circuits/:id` | Circuitos com `categoryIds`, `status`, `period`, `rules`, `rankingConfig { countBestStages, minStagesForRanking }`. Exclusão só sem etapas. |
| POST | `/admin/circuits/:id/archive` | Arquiva sem apagar histórico. |
| GET/POST/PUT/DELETE | `/admin/categories`, `/admin/categories/:id` | Categorias: `sport` (BEACH_TENNIS, BEACH_VOLLEYBALL, FOOTVOLLEY), `scoreFormat` (padrão do esporte se omitido), `participantType` (FIXED_PAIR ou ROTATING), tamanhos de grupo, classificados por grupo, `tiebreakers`, `standingPoints`. |
| GET | `/admin/athletes?search=&categoryId=&active=&page=&pageSize=` | Lista paginada. |
| POST | `/admin/athletes` | Cadastro individual (`categoryIds` liga às categorias). |
| POST | `/admin/athletes/bulk` | `{ names: [...], categoryIds }` — cadastro em lote; nomes já existentes são ignorados. |
| PUT/DELETE | `/admin/athletes/:id` | Atletas com histórico não podem ser apagados (desative). |

## Etapas e inscrições

| Método | Rota | Descrição |
|---|---|---|
| GET/POST/PUT/DELETE | `/admin/stages`, `/admin/stages/:id` | Etapas (`circuitId`, data, local, `format`: GROUPS, GROUPS_KNOCKOUT ou KNOCKOUT, `status`, `categoryIds`). |
| POST | `/admin/stages/:id/categories` | `{ categoryId }` — adiciona categoria à etapa (copia as regras da categoria). |
| GET/PUT/DELETE | `/admin/stages/categories/:scId` | Regras da categoria nesta etapa (podem ser diferentes da categoria). |
| GET | `/admin/stages/categories/:scId/registrations` | Inscritos. |
| POST | `/admin/stages/categories/:scId/registrations` | `{ athlete1Id, athlete2Id?, seed? }` — dupla (fixas) ou atleta (rotativas). |
| POST | `/admin/stages/categories/:scId/registrations/bulk` | `{ lines: ["Fulano / Ciclano", ...] }` ou `{ entries: [...] }`. Nomes novos viram atletas. |
| PUT/DELETE | `/admin/stages/registrations/:regId` | Cabeça de chave / remover (só antes de gerar os grupos). |

As inscrições acontecem fora do sistema; aqui a arena lança os participantes confirmados. Um atleta não entra duas vezes na mesma categoria da etapa.

## Grupos, partidas e resultados

| Método | Rota | Descrição |
|---|---|---|
| POST | `/admin/stage-categories/:id/groups/preview` | `{ mode: RANDOM \| SEEDED, seed?, groupSize? }` — prévia (nada é gravado). |
| POST | `/admin/stage-categories/:id/groups/confirm` | `{ groups: [[registrationId,...],...] }` — grava grupos e cria todas as partidas em transação. Só passa uma vez. |
| DELETE | `/admin/stage-categories/:id/groups` | Desfaz os grupos se nenhum resultado foi lançado. |
| GET | `/admin/stage-categories/:id/board` | Inscritos, grupos, classificação e partidas. |
| GET | `/admin/stage-categories/:id/knockout/preview` | Classificados e chave do mata-mata. |
| POST | `/admin/stage-categories/:id/knockout/confirm` | Cria a chave (byes avançam sozinhos). |
| DELETE | `/admin/stage-categories/:id/knockout` | Desfaz a chave se nenhuma partida dela tiver resultado. |
| GET | `/admin/matches?stageId=&stageCategoryId=&status=pending` | Partidas para lançamento. |
| PUT | `/admin/matches/:id/schedule` | `{ court, scheduledAt, status }` |
| POST | `/admin/matches/:id/result` | `{ sets: [{a,b}], walkover?, winnerSide?, reason? }` — correção exige `reason`. |
| DELETE | `/admin/matches/:id/result` | `{ reason }` — apaga o placar atual (fica no histórico). |
| GET | `/admin/matches/:id/history` | Todas as versões do placar. |

Cada resultado recalcula a classificação do grupo, avança o vencedor no mata-mata e, se a categoria já foi homologada, recalcula pontos e ranking.

Regras de consistência:
- Lançamentos simultâneos na mesma partida são processados um de cada vez (trava da linha da partida).
- No mata-mata, trocar o vencedor de um jogo exige que o jogo seguinte ainda não tenha resultado.
- Com a chave já criada, uma correção na fase de grupos que mude os classificados é recusada; desfaça a chave (antes de lançar resultados nela) e corrija.
- Mudar critérios de desempate ou pontos da classificação recalcula todos os grupos.

## Classificação final, pontuação e ranking

| Método | Rota | Descrição |
|---|---|---|
| GET | `/admin/stage-categories/:id/final-standings` | Classificação final calculada. |
| PUT | `/admin/stage-categories/:id/placement-overrides` | `{ overrides: [{ registrationId, placement }] }` — ajuste manual. |
| POST | `/admin/stage-categories/:id/homologate` | Atribui pontos (guardando a tabela usada) e atualiza o ranking. |
| POST | `/admin/stage-categories/:id/reopen` | `{ reason }` — retira os pontos (somente ADMIN). |
| GET/POST/PUT/DELETE | `/admin/scoring-rules` | Tabelas de pontuação: faixas de colocação, participação, pontos por vitória, arredondamento e mínimo de jogos. Escopo por etapa, circuito e/ou categoria; `isDefault` para a padrão. |
| GET | `/admin/rankings?circuitId=&categoryId=` | Ranking com pontos por etapa. |
| POST | `/admin/rankings/recompute` | `{ circuitId, categoryId }` |

## Exportações (Excel)

| Rota | Conteúdo |
|---|---|
| `/admin/exports/ranking?circuitId=&categoryId=` | Ranking com pontos por etapa. |
| `/admin/exports/stage-categories/:id` | Participantes, grupos, partidas e classificação final (4 abas). |
| `/admin/exports/points-history?circuitId=&categoryId=&athleteId=` | Histórico de pontuação. |

## Portal público (sem login)

| Rota | Conteúdo |
|---|---|
| `/public/arena` | Nome e identidade visual. |
| `/public/home` | Circuito atual, etapas recentes e próximas, destaques do ranking, resultados recentes. |
| `/public/circuits`, `/public/circuits/:id/stages` | Circuitos e etapas. |
| `/public/stages/:id` | Informações e categorias da etapa. |
| `/public/stage-categories/:id` | Participantes, grupos, partidas, resultados e classificação final. |
| `/public/rankings?circuitId=&categoryId=` | Ranking. |
| `/public/results?stageId=` | Resultados recentes. |
| `/public/athletes?search=`, `/public/athletes/:id` | Perfil: rankings, resultados por etapa, vitórias/derrotas, partidas e evolução no ranking. Nunca expõe telefone, e-mail ou nascimento. |

### Formato do placar (`scoreFormat`)

`{ unit: "GAMES" | "POINTS", setsToWin, target, lastSetTarget?, winBy }`

| Esporte | Padrão | Exemplos aceitos |
|---|---|---|
| Beach tennis | `GAMES`, 1 set, até 6 | 6-4, 7-5, 7-6 |
| Vôlei de areia | `POINTS`, melhor de 3, até 21, decisivo até 15, 2 de vantagem | 21-18 19-21 15-12; 26-24 |
| Futevôlei | `POINTS`, 1 set, até 18, 2 de vantagem | 18-12, 20-18 |

## Agendamento de quadras (módulo `bookings`)

| Método | Rota | Descrição |
|---|---|---|
| GET/POST/PUT/DELETE | `/admin/courts`, `/admin/courts/:id` | Quadras com `sports` e `hours: [{ weekday, openTime, closeTime, slotMinutes, priceCents }]` (ADMIN). Quadra com histórico não é excluída. |
| GET | `/admin/agenda?date=` | Agenda do dia: horários de cada quadra com reservas e bloqueios. |
| GET | `/admin/bookings?from=&to=&status=&search=` | Reservas do período (busca por nome, telefone ou código). |
| POST | `/admin/bookings` | `{ courtId, date, start, end, customerName, customerPhone?, priceCents?, repeatWeeks?, skipConflicts? }` — confirmada na hora; `repeatWeeks` cria mensalista. Conflito responde 409 com as datas. |
| PUT | `/admin/bookings/:id/status` | `CONFIRMED`, `CANCELLED`, `COMPLETED`, `NO_SHOW` (transições válidas). |
| PUT | `/admin/bookings/:id` | Pago, valor, observação. |
| POST | `/admin/bookings/:id/cancel-series` | Cancela as próximas reservas do mensalista. |
| POST/GET/DELETE | `/admin/blocks` | Bloqueio de quadras por período (`{ date, start, end, reason, courtIds }`); avisa reservas afetadas. |
| GET | `/public/bookings/courts` | Quadras ativas. |
| GET | `/public/bookings/availability?date=&sport=` | Horários (`FREE`, `BUSY`, `PAST`, `TOO_FAR`) e preços. Nunca mostra quem reservou. |
| POST | `/public/bookings` | `{ courtId, date, start, slots, customerName, customerPhone, sport? }` → `{ code, status: PENDING }`. |
| GET | `/public/bookings/:code` | Consulta pelo código (telefone mascarado). |
| POST | `/public/bookings/:code/cancel` | Cancelamento pelo cliente até `cancelUntilHours` antes. |

Regras da arena (`bookingSettings`): `minAdvanceMinutes`, `maxDaysAhead`, `cancelUntilHours`, `requireConfirmation`, `maxActivePerPhone`.

## Cardápio e pedidos (módulo `menu`)

| Método | Rota | Descrição |
|---|---|---|
| GET/POST/PUT/DELETE | `/admin/menu/categories` | Categorias do cardápio (ADMIN). |
| POST/PUT/DELETE | `/admin/menu/items` | Itens com `priceCents`, `imageUrl`, `available` (o atendimento só troca `available`). |
| GET | `/admin/menu/orders?date=&status=&active=true` | Pedidos do dia com totais (vendido e recebido). |
| POST | `/admin/menu/orders` | Pedido lançado no balcão. |
| PUT | `/admin/menu/orders/:id/status` | `PREPARING` → `READY` → `DELIVERED`, ou `CANCELLED`. |
| PUT | `/admin/menu/orders/:id/payment` | `{ paid, paymentMethod: PIX \| DINHEIRO \| CARTAO_CREDITO \| CARTAO_DEBITO \| OUTRO }` |
| GET | `/public/menu` | Cardápio disponível. |
| POST | `/public/menu/orders` | `{ customerName, location, items: [{ menuItemId, quantity, notes? }] }` → `{ code, number, totalCents }`. O total é sempre calculado no servidor. |
| GET | `/public/menu/orders/:code` | Acompanhamento do pedido. |

## Caixa e relatório financeiro (`/api/admin/finance`, administrador e atendimento)

Reservas e pedidos pagos entram no caixa pela **data do recebimento** (`paidAt`). Cancelados não contam.

| Método | Rota | Descrição |
|---|---|---|
| GET | `/summary?from=AAAA-MM-DD&to=AAAA-MM-DD` | Totais, por forma de pagamento, por origem, dia a dia, movimentos, a receber e fechamentos (padrão: hoje; até 400 dias) |
| GET | `/categories` | Categorias de entrada e de saída |
| POST | `/entries` | Lançamento avulso `{ kind: IN|OUT, category, description, amountCents, paymentMethod, date? }` |
| DELETE | `/entries/:id` | Excluir lançamento (só administrador; dia não fechado) |
| POST | `/closings` | Fechar o caixa do dia `{ date?, countedCashCents, notes? }` — guarda esperado × contado |
| DELETE | `/closings/:id` | Reabrir caixa (só administrador) |
| GET | `/export?from&to` | Planilha .xlsx (Resumo, Movimentos, A receber, Fechamentos) |

Formas de pagamento: `PIX`, `DINHEIRO`, `CARTAO_CREDITO`, `CARTAO_DEBITO`, `OUTRO`. Também aceitas em `PUT /api/admin/bookings/:id` (`paid`, `paymentMethod`), `POST /api/admin/bookings` e `POST /api/admin/menu/orders` (`paid`, `paymentMethod`).

## Lista de espera (módulo `bookings`)

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/public/bookings/waitlist` | Entrar na fila de um horário ocupado `{ courtId, date, start, slots?, customerName, customerPhone }` → código e posição |
| GET | `/api/public/bookings/waitlist/:code` | Situação: `WAITING`, `NOTIFIED` (liberou), `BOOKED`, `CANCELLED`, `EXPIRED` |
| POST | `/api/public/bookings/waitlist/:code/cancel` | Sair da fila |
| GET | `/api/admin/waitlist?status&date` | Fila do painel (padrão: aguardando + liberou), com posição |
| PUT | `/api/admin/waitlist/:id` | `{ contacted: true }` (já avisei) ou `{ status: 'CANCELLED' }` |

A agenda do dia (`GET /api/admin/agenda`) também devolve `waitlist`.

## Mural "encontrar parceiro" (arenas com reservas ou torneios)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/public/partners/meta` | Níveis, o que procura, esportes e categorias da arena |
| GET | `/api/public/partners?sport&level&date` | Anúncios abertos, com o WhatsApp de quem publicou |
| POST | `/api/public/partners` | Publicar `{ name, phone, sport, level, category?, lookingFor, date, time, message?, consent: true }` → devolve `code` |
| POST | `/api/public/partners/mine/:code/close` | "Já encontrei" |
| GET | `/api/admin/partners` | Anúncios da última semana em diante |
| DELETE | `/api/admin/partners/:id` | Remover do mural (moderação) |

## Painel master (`/api/platform`, somente o dono da plataforma)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/platform/dashboard` | Arenas por status, receita mensal das ativas, vencidas e atividades. |
| GET | `/platform/arenas?status=&search=` | Arenas (com indicação de vencida). |
| POST | `/platform/arenas` | Cria arena (`slug`, `name`, cores, esportes, módulos, plano, valor, vencimento) com o administrador (`admin: { name, email, password }`). |
| GET/PUT | `/platform/arenas/:id` | Detalhes e edição (inclui `status`: TRIAL, ACTIVE, SUSPENDED, CANCELLED, e `modules`). |
| POST | `/platform/arenas/:id/logo` | Logo da arena (campo `file`). |
| POST | `/platform/arenas/:id/payments` | Registra pagamento: ativa e avança o vencimento (`months` ou `paidUntil`). |
| POST | `/platform/arenas/:id/users` | Cria usuário para a arena. |
| POST | `/platform/arenas/:id/enter` | Token de suporte (2 h) para entrar no painel da arena. |
| GET | `/platform/audit-logs?arenaId=` | Auditoria. |
