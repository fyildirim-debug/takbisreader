// Yönetim paneli: tema ve kenar çubuğu tercihi İLK BOYAMADAN ÖNCE uygulanır.
// CSP satır içi betiğe izin vermediği için bu küçük dosya <head>'de eşzamanlı yüklenir;
// modül değildir (modüller ertelenir, sayfa bir an yanlış temada görünürdü).
(function () {
  var kok = document.documentElement;
  try {
    var tema = localStorage.getItem('takbis_admin_tema');
    if (tema === 'acik') kok.setAttribute('data-theme', 'light');
    else if (tema === 'koyu') kok.setAttribute('data-theme', 'dark');
    if (localStorage.getItem('takbis_admin_kenar') === 'dar') kok.classList.add('kenar-dar');
  } catch (e) { /* depolama kapalı: sistem teması */ }
})();
