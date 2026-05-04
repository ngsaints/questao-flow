import db from './server/utils/database.js';

console.log('🔓 Desbloqueando todas as chaves Gemini...\n');

try {
  // Desbloqueia todas as chaves
  const result = db.prepare(`
    UPDATE gemini_keys 
    SET is_blocked = 0, 
        block_until = NULL, 
        consecutive_errors = 0
  `).run();

  console.log(`✅ ${result.changes} chave(s) desbloqueada(s)\n`);

  // Mostra status das chaves
  const keys = db.prepare('SELECT id, name, enabled, is_blocked, rate_limit_hits FROM gemini_keys').all();
  
  console.log('📊 Status das chaves:');
  keys.forEach(key => {
    const status = key.enabled ? (key.is_blocked ? '🔒 Bloqueada' : '✅ Disponível') : '❌ Desabilitada';
    console.log(`  - ${key.name}: ${status} (Rate limits: ${key.rate_limit_hits})`);
  });

  console.log('\n✨ Pronto! Você pode processar PDFs novamente.');
  console.log('⚠️  Lembre-se: Free Tier tem limite de 20 requisições/dia no gemini-2.5-flash\n');
  
} catch (err) {
  console.error('❌ Erro:', err.message);
  process.exit(1);
}

process.exit(0);
