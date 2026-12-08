// Entrada do dono da plataforma no painel da arena (token de suporte recebido pelo endereço)
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { tokens } from '../../lib/api.js';
import { useAuth } from '../../lib/context.jsx';
import { Spinner } from '../../components/ui.jsx';

export default function SupportEntry() {
  const navigate = useNavigate();
  const { refresh } = useAuth();
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const token = hash.get('token');
    // o token vem depois do "#" (não vai para o servidor nem para o histórico de acesso) e é apagado da barra
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (token) tokens.arena = token;
    refresh().then(() => navigate('/painel', { replace: true }));
  }, [navigate, refresh]);
  return <Spinner label="Entrando no painel da arena" />;
}
