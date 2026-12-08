"""Teste de fumaça no navegador: master, portal e painel da arena."""
import sys, re, time
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:5173'
SHOTS = 'e2e/shots'
errors = []
results = []


def watch(page, tag):
    page.on('pageerror', lambda e: errors.append(f'[{tag}] pageerror: {e}'))
    page.on('console', lambda m: m.type == 'error' and errors.append(f'[{tag}] console: {m.text}'))


def step(name, fn):
    try:
        fn()
        results.append(('ok', name))
    except Exception as e:  # noqa
        results.append(('FALHA', f'{name}: {str(e).splitlines()[0][:220]}'))


def shot(page, name, full=True):
    page.wait_for_timeout(350)
    page.screenshot(path=f'{SHOTS}/{name}.png', full_page=full)


with sync_playwright() as p:
    browser = p.chromium.launch(args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1366, 'height': 860}, locale='pt-BR', accept_downloads=True)
    page = ctx.new_page()
    watch(page, 'desktop')

    # ---------------- Master ----------------
    def master_login():
        page.goto(f'{BASE}/master')
        page.get_by_label('E-mail').fill('master@plataforma.local')
        page.get_by_label('Senha').fill('admin12345')
        page.get_by_role('button', name='Entrar').click()
        expect(page.get_by_role('heading', name='Visão geral')).to_be_visible()
        shot(page, '01-master-visao-geral')
    step('master: login e visão geral', master_login)

    def master_arenas():
        page.get_by_role('navigation', name='Painel master').get_by_role('link', name='Arenas').click()
        expect(page.get_by_text('Sand Winner').first).to_be_visible()
        shot(page, '02-master-arenas')
        page.get_by_role('link', name=re.compile('Sand Winner')).click()
        expect(page.get_by_role('heading', name='Sand Winner')).to_be_visible()
        page.locator('input[type=file]').set_input_files('e2e/logo-exemplo.png')
        expect(page.get_by_text('Logo atualizada')).to_be_visible()
        page.get_by_label('WhatsApp').fill('(45) 99808-2917')
        page.get_by_label('Instagram').fill('@sandwinner')
        page.get_by_role('button', name='Salvar alterações').click()
        expect(page.get_by_text('Arena salva')).to_be_visible()
        shot(page, '03-master-arena-detalhe')
    step('master: arena, logo, contatos', master_arenas)

    def master_create():
        page.get_by_role('navigation', name='Painel master').get_by_role('link', name='Arenas').click()
        page.get_by_role('button', name='Nova arena').click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_label('Nome da arena').fill('Arena Praia Azul')
        expect(dlg.get_by_label('Subdomínio')).to_have_value('arena-praia-azul')
        dlg.get_by_role('button', name='Futevôlei').click()
        dlg.get_by_label('Nome', exact=True).fill('Carla Dona')
        dlg.get_by_label('E-mail').fill('carla@praiaazul.local')
        dlg.get_by_label('Senha inicial').fill('praia12345')
        shot(page, '04-master-nova-arena', full=False)
        dlg.get_by_role('button', name='Criar arena').click()
        expect(page.get_by_role('heading', name='Arena Praia Azul')).to_be_visible()
    step('master: criar arena', master_create)

    def master_support():
        page.goto(f'{BASE}/master/arenas')
        page.get_by_role('link', name=re.compile('Sand Winner')).click()
        with ctx.expect_page() as pop:
            page.get_by_role('button', name='Entrar como suporte').click()
        sp = pop.value
        watch(sp, 'suporte')
        sp.wait_for_load_state()
        expect(sp.get_by_text(re.compile('suporte', re.I)).first).to_be_visible(timeout=10000)
        expect(sp.get_by_role('heading', name=re.compile('Olá'))).to_be_visible()
        shot(sp, '05-painel-entrando-como-suporte', full=False)
        sp.close()
    step('master: entrar como suporte', master_support)

    # ---------------- Portal ----------------
    def portal_home():
        page.goto(f'{BASE}/?arena=sandwinner')
        expect(page.get_by_role('heading', name='Líderes do ranking')).to_be_visible()
        shot(page, '10-portal-inicio')
    step('portal: início', portal_home)

    def portal_ranking():
        page.get_by_role('navigation', name='Seções do portal').first.get_by_role('link', name='Ranking').click()
        expect(page.get_by_label('Pódio')).to_be_visible()
        shot(page, '11-portal-ranking')
    step('portal: ranking', portal_ranking)

    def portal_stage():
        page.get_by_role('navigation', name='Seções do portal').first.get_by_role('link', name='Etapas').click()
        page.get_by_role('link', name=re.compile('Etapa 2')).click()
        expect(page.get_by_role('heading', name='Categorias')).to_be_visible()
        shot(page, '12-portal-etapa')
        page.get_by_role('link', name=re.compile('Masculino B')).click()
        expect(page.get_by_text('Grupo A').first).to_be_visible()
        shot(page, '13-portal-grupos')
    step('portal: etapa e grupos', portal_stage)

    def portal_ko():
        page.goto(f'{BASE}/etapas')
        page.get_by_role('link', name=re.compile('Etapa 1')).click()
        page.get_by_role('link', name=re.compile('Masculino B')).first.click()
        expect(page.get_by_role('tab', name=re.compile('Classificação final')).or_(page.get_by_role('button', name=re.compile('Classificação final')))).to_be_visible()
        shot(page, '14-portal-classificacao-final')
        page.get_by_text('Mata-mata', exact=True).click()
        page.wait_for_timeout(300)
        shot(page, '15-portal-mata-mata')
    step('portal: etapa finalizada e chave', portal_ko)

    def portal_athlete():
        page.goto(f'{BASE}/ranking')
        page.locator('table a').first.click()
        expect(page.get_by_role('heading', name='Evolução no ranking')).to_be_visible()
        shot(page, '16-portal-atleta')
        page.get_by_role('button', name='Gerar story').click()
        with page.expect_download() as dl:
            page.get_by_role('button', name='Baixar imagem').click()
        dl.value.save_as(f'{SHOTS}/17-story-atleta.png')
        shot(page, '17b-portal-story-modal', full=False)
        page.keyboard.press('Escape')
    step('portal: atleta e story', portal_athlete)

    booking_code = {}

    def portal_booking():
        page.goto(f'{BASE}/reservar')
        page.get_by_label('Dia').get_by_role('button').nth(1).click()  # amanhã
        court = page.get_by_role('region').first
        free = court.locator('button[aria-pressed]:not([disabled])')
        free.nth(10).click()
        free.nth(11).click()
        shot(page, '20-portal-reservar')
        page.get_by_role('button', name='Continuar').click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_label('Nome').fill('João Teste')
        dlg.get_by_label('WhatsApp com DDD').fill('(45) 99911-2233')
        dlg.get_by_role('button', name=re.compile('Reservar')).click()
        expect(page.get_by_role('heading', name='Reserva enviada')).to_be_visible()
        booking_code['url'] = page.url
        shot(page, '21-portal-reserva-enviada')
    step('portal: reservar quadra (2 horários)', portal_booking)

    def portal_menu():
        page.goto(f'{BASE}/cardapio?local=Mesa%204')
        page.get_by_role('button', name='Adicionar').first.click()
        page.get_by_role('button', name=re.compile('^Adicionar ')).first.click()  # +1 no stepper
        page.get_by_role('button', name='Adicionar').nth(1).click()
        shot(page, '22-portal-cardapio', full=False)
        page.get_by_role('button', name='Ver pedido').click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_label('Seu nome').fill('Marina')
        expect(dlg.get_by_label('Mesa ou quadra')).to_have_value('Mesa 4')
        dlg.get_by_role('button', name=re.compile('Enviar pedido')).click()
        expect(page.get_by_text('O bar recebeu seu pedido.')).to_be_visible()
        shot(page, '23-portal-pedido-status')
    step('portal: cardápio e pedido', portal_menu)

    # ---------------- Painel da arena ----------------
    def admin_login():
        page.evaluate("localStorage.removeItem('token:sandwinner')")
        page.goto(f'{BASE}/painel')
        page.get_by_label('E-mail').fill('admin@arena.local')
        page.get_by_label('Senha').fill('admin12345')
        page.get_by_role('button', name='Entrar').click()
        page.wait_for_url(re.compile(r'/painel$'))
        page.wait_for_timeout(800)
        shot(page, '30-painel-visao-geral')
    step('painel: login admin', admin_login)

    def admin_pages():
        for path, name, text in [
            ('agenda', '31-painel-agenda', 'João Teste'),
            ('reservas', '32-painel-reservas', 'João Teste'),
            ('pedidos', '33-painel-pedidos', 'Marina'),
            ('cardapio', '34-painel-cardapio', 'Bebidas'),
            ('qrcodes', '35-painel-qrcodes', 'Mesa 1'),
            ('configuracoes', '36-painel-configuracoes', 'Identidade visual'),
            ('usuarios', '37-painel-usuarios', 'admin@arena.local'),
            ('auditoria', '38-painel-historico', 'Histórico de ações'),
            ('etapas', '39-painel-etapas', 'Etapa 2'),
            ('ranking', '40-painel-ranking', 'Ranking'),
            ('posts', '41-painel-posts', 'Posts'),
            ('atletas', '42-painel-atletas', 'Atletas'),
            ('categorias', '43-painel-categorias', 'Categorias'),
            ('circuitos', '44-painel-circuitos', 'Circuitos'),
            ('pontuacao', '45-painel-pontuacao', 'Pontuação'),
            ('quadras', '46-painel-quadras', 'Quadra'),
        ]:
            def one(path=path, name=name, text=text):
                page.goto(f'{BASE}/painel/{path}')
                if path == 'agenda':
                    page.get_by_label('Próximo dia').click()
                expect(page.get_by_text(text).first).to_be_visible(timeout=8000)
                shot(page, name)
            step(f'painel: {path}', one)
    admin_pages()

    def admin_confirm_booking():
        page.goto(f'{BASE}/painel/reservas')
        page.get_by_text('João Teste').first.click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_role('button', name=re.compile('Confirmar')).first.click()
        page.wait_for_timeout(600)
        page.goto(booking_code['url'])
        expect(page.get_by_role('heading', name=re.compile('confirmada', re.I))).to_be_visible()
    step('painel: confirmar reserva → cliente vê confirmada', admin_confirm_booking)

    def admin_order_flow():
        page.goto(f'{BASE}/painel/pedidos')
        page.get_by_role('button', name='Começar preparo').first.click()
        expect(page.get_by_role('region', name='Em preparo').get_by_text('Marina')).to_be_visible()
        page.get_by_role('button', name='Pronto').first.click()
        page.get_by_role('button', name='Receber').first.click()
        page.get_by_role('dialog').get_by_role('button', name=re.compile('Confirmar')).click()
        expect(page.get_by_text('Pagamento registrado')).to_be_visible()
        shot(page, '47-painel-pedidos-fluxo')
    step('painel: fluxo do pedido', admin_order_flow)

    def admin_stage():
        page.goto(f'{BASE}/painel/etapas')
        page.get_by_role('link', name=re.compile('Etapa 2')).first.click()
        page.get_by_role('tab', name=re.compile('Masculino B')).first.click()
        page.get_by_text('Grupos e jogos').first.click()
        page.wait_for_timeout(500)
        shot(page, '48-painel-etapa-grupos')
        page.get_by_role('button', name='Lançar placar').first.click()
        expect(page.get_by_role('dialog')).to_be_visible()
        shot(page, '49-painel-lancar-placar', full=False)
        page.keyboard.press('Escape')
    step('painel: etapa e lançar placar', admin_stage)

    def settings_save():
        page.goto(f'{BASE}/painel/configuracoes')
        page.get_by_label('Endereço').fill('Rua das Quadras, 100')
        page.get_by_role('button', name='Salvar alterações').click()
        expect(page.get_by_text('Dados da arena salvos')).to_be_visible()
    step('painel: salvar configurações', settings_save)

    # ---------------- Celular ----------------
    m = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    mp = m.new_page()
    watch(mp, 'celular')

    def mobile():
        mp.goto(f'{BASE}/?arena=sandwinner')
        expect(mp.get_by_role('heading', name='Líderes do ranking')).to_be_visible()
        shot(mp, '50-celular-inicio', full=False)
        mp.goto(f'{BASE}/reservar')
        mp.wait_for_timeout(800)
        shot(mp, '51-celular-reservar', full=False)
        mp.goto(f'{BASE}/cardapio?local=Quadra%202')
        mp.get_by_role('button', name='Adicionar').first.click()
        shot(mp, '52-celular-cardapio', full=False)
        mp.goto(f'{BASE}/ranking')
        mp.wait_for_timeout(800)
        shot(mp, '53-celular-ranking', full=False)
        mp.goto(f'{BASE}/painel')
        mp.get_by_label('E-mail').fill('atendimento@arena.local')
        mp.get_by_label('Senha').fill('admin12345')
        mp.get_by_role('button', name='Entrar').click()
        mp.wait_for_timeout(1200)
        shot(mp, '54-celular-painel-atendente', full=False)
    step('celular: portal e painel', mobile)

    browser.close()

for status, name in results:
    print(f'{status:6} {name}')
print('\nERROS NO NAVEGADOR:' if errors else '\nsem erros no navegador')
for e in dict.fromkeys(errors):
    print(' ', e[:300])
sys.exit(1 if any(s != 'ok' for s, _ in results) else 0)
