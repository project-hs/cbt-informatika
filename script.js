/**
 * ==========================================================================
 * TEMPELKAN URL WEB APP GOOGLE APPS SCRIPT ANDA DI BAWAH INI
 * ==========================================================================
 */
const GAS_API_URL = "https://script.google.com/macros/s/AKfycbyGtEZOCB_2CxqnHt4PzAlK4PeKkfehRe-GC5VZ9FIcdjAEhiKAyNQTl0NimFly3FQCfw/exec";

let APP_CONFIG = {
  namaSekolah: "SMK NEGERI 1 SAWAN",
  judulAplikasi: "CBT INFORMATIKA",
  mataPelajaran: "INFORMATIKA (LATIHAN SUMATIF AKHIR TAHUN - KELAS X)",
  durasiMenit: 120,
  jumlahSoal: 50,
  maksPelanggaran: 5,
  daftarKelas: [
    "X PH 1", "X PH 2", "X PH 3", "X PH 4"
  ]
};

const STATE = {
  phase: 'LOGIN',
  idUjian: null,
  siswa: null,
  soalList: [],
  currentIndex: 0,
  jawaban: {},
  waktuJawab: {},
  sisaWaktuDetik: 0,
  pelanggaran: 0,
  reachedLastSoal: false,
  timerInterval: null,
  syncTimeout: null,
  isSubmitting: false,
  lastCheatTimestamp: 0,
  hasilData: null,
  reviewIndex: 0
};

const STORAGE_KEY = 'CBT_VERCEL_SESSION_V1';

/**
 * Helper Komunikasi ke Google Apps Script API
 */
async function callGasApi(payloadObj) {
  const response = await fetch(GAS_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payloadObj)
  });
  if (!response.ok) {
    throw new Error("HTTP Error " + response.status);
  }
  return await response.json();
}

document.addEventListener('DOMContentLoaded', async () => {
  terapkanKonfigurasiUI();
  bindEvents();

  // Sinkronkan config terbaru dari server Google Sheets jika URL sudah diisi
  if (!GAS_API_URL.includes("GANTI_DENGAN_ID")) {
    try {
      const res = await callGasApi({ action: "getConfig" });
      if (res && res.success && res.config) {
        APP_CONFIG = res.config;
        terapkanKonfigurasiUI();
      }
    } catch (e) {
      console.warn("Menggunakan konfigurasi lokal default:", e.message);
    }
  }

  cekSesiTersimpanSaatRefresh();
});

function terapkanKonfigurasiUI() {
  document.getElementById('lblNamaSekolah').textContent = APP_CONFIG.namaSekolah;
  document.getElementById('lblJudulAplikasi').textContent = APP_CONFIG.judulAplikasi;
  document.getElementById('lblMataPelajaran').textContent = APP_CONFIG.mataPelajaran;
  document.getElementById('lblJumlahSoalInfo').textContent = APP_CONFIG.jumlahSoal + ' butir';
  document.getElementById('lblDurasiInfo').textContent = APP_CONFIG.durasiMenit + ' menit';
  document.getElementById('lblMaksPelanggaranInfo').textContent = APP_CONFIG.maksPelanggaran + ' kali';
  document.getElementById('confirmMaxViolation').textContent = APP_CONFIG.maksPelanggaran;
  document.getElementById('violationMax').textContent = APP_CONFIG.maksPelanggaran;

  const selectKelas = document.getElementById('selectKelas');
  selectKelas.innerHTML = '<option value="">-- Pilih Kelas --</option>';
  APP_CONFIG.daftarKelas.forEach(kls => {
    const opt = document.createElement('option');
    opt.value = kls;
    opt.textContent = kls;
    selectKelas.appendChild(opt);
  });
}

async function cekSesiTersimpanSaatRefresh() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return;

  try {
    const parsed = JSON.parse(saved);
    if (parsed && parsed.nama && parsed.kelas && parsed.absen) {
      showLoading('Memulihkan sesi ujian Anda dari server...');
      const res = await callGasApi({ action: 'mulaiUjian', payload: parsed });
      hideLoading();
      if (res && res.success) {
        masukKeHalamanUjian(res);
        if (res.resumed) showToast('Sesi ujian dipulihkan. Jawaban dan waktu tetap terjaga.');
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    }
  } catch (e) {
    hideLoading();
    localStorage.removeItem(STORAGE_KEY);
  }
}

function bindEvents() {
  document.getElementById('formLogin').addEventListener('submit', (e) => {
    e.preventDefault();
    const nama = document.getElementById('inputNama').value.trim();
    const kelas = document.getElementById('selectKelas').value.trim();
    const absen = document.getElementById('inputAbsen').value.trim();

    if (!nama || nama.length < 2) return tampilkanErrorLogin('Nama lengkap siswa wajib diisi (minimal 2 karakter).');
    if (!kelas) return tampilkanErrorLogin('Silakan pilih kelas terlebih dahulu.');
    if (!absen || !/^\d+$/.test(absen) || parseInt(absen, 10) <= 0) return tampilkanErrorLogin('Nomor absen wajib diisi dengan angka yang valid.');

    sembunyikanErrorLogin();
    document.getElementById('startConfirmDetails').innerHTML = `
      <div><strong>Nama:</strong> ${escapeHtml(nama)}</div>
      <div><strong>Kelas:</strong> ${escapeHtml(kelas)}</div>
      <div><strong>Nomor Absen:</strong> ${escapeHtml(absen)}</div>
    `;
    document.getElementById('modalStartConfirm').classList.remove('hidden');
  });

  document.getElementById('btnCancelStart').addEventListener('click', () => {
    document.getElementById('modalStartConfirm').classList.add('hidden');
  });

  document.getElementById('btnConfirmStart').addEventListener('click', async () => {
    document.getElementById('modalStartConfirm').classList.add('hidden');
    const payload = {
      nama: document.getElementById('inputNama').value.trim(),
      kelas: document.getElementById('selectKelas').value.trim(),
      absen: document.getElementById('inputAbsen').value.trim()
    };

    showLoading('Menyiapkan soal ujian Anda...');
    try {
      const res = await callGasApi({ action: 'mulaiUjian', payload: payload });
      hideLoading();
      if (res && res.success && Array.isArray(res.soal) && res.soal.length > 0) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        masukKeHalamanUjian(res);
      } else {
        localStorage.removeItem(STORAGE_KEY);
        tampilkanErrorLogin((res && res.message) || 'Gagal memuat soal dari server.');
      }
    } catch (err) {
      hideLoading();
      tampilkanErrorLogin('Gagal terhubung ke API Google Sheets: ' + err.message);
    }
  });

  document.getElementById('btnPrevSoal').addEventListener('click', () => {
    if (STATE.currentIndex > 0) { STATE.currentIndex--; renderSoalAktif(); }
  });

  document.getElementById('btnNextSoal').addEventListener('click', () => {
    if (STATE.currentIndex < STATE.soalList.length - 1) { STATE.currentIndex++; renderSoalAktif(); }
  });

  document.getElementById('btnSubmitLastSoal').addEventListener('click', bukaModalKirimJawaban);
  document.getElementById('btnOpenSubmitModal').addEventListener('click', bukaModalKirimJawaban);

  document.getElementById('btnToggleNavMobile').addEventListener('click', () => document.getElementById('navDrawer').classList.add('open'));
  document.getElementById('btnCloseNavMobile').addEventListener('click', () => document.getElementById('navDrawer').classList.remove('open'));
  document.getElementById('btnCancelSubmit').addEventListener('click', () => document.getElementById('modalSubmitConfirm').classList.add('hidden'));

  document.getElementById('btnConfirmSubmit').addEventListener('click', () => {
    document.getElementById('modalSubmitConfirm').classList.add('hidden');
    eksekusiKirimUjian('MANUAL_SUBMIT');
  });

  document.getElementById('btnAckCheat').addEventListener('click', () => document.getElementById('modalCheatWarning').classList.add('hidden'));

  document.getElementById('btnRestartAfterReset').addEventListener('click', resetKeHalamanLogin);
  document.getElementById('btnRetakeFromResult').addEventListener('click', resetKeHalamanLogin);

  document.getElementById('btnRevPrev').addEventListener('click', () => {
    if (STATE.reviewIndex > 0) { STATE.reviewIndex--; renderPembahasanAktif(); }
  });

  document.getElementById('btnRevNext').addEventListener('click', () => {
    if (STATE.hasilData && STATE.reviewIndex < STATE.hasilData.pembahasan.length - 1) { STATE.reviewIndex++; renderPembahasanAktif(); }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' || document.hidden) deteksiPelanggaran('Visibility Hidden', 'Siswa menyembunyikan tab atau berpindah aplikasi');
  });
  window.addEventListener('blur', () => deteksiPelanggaran('Window Blur', 'Jendela browser ujian kehilangan fokus'));
  window.addEventListener('pagehide', () => deteksiPelanggaran('Page Hide', 'Halaman ujian ditinggalkan (pagehide)'));
}

function resetKeHalamanLogin() {
  localStorage.removeItem(STORAGE_KEY);
  if (STATE.timerInterval) clearInterval(STATE.timerInterval);
  if (STATE.syncTimeout) clearTimeout(STATE.syncTimeout);
  STATE.phase = 'LOGIN';
  STATE.idUjian = null;
  STATE.soalList = [];
  STATE.currentIndex = 0;
  STATE.jawaban = {};
  STATE.waktuJawab = {};
  STATE.pelanggaran = 0;
  STATE.reachedLastSoal = false;
  STATE.isSubmitting = false;
  STATE.hasilData = null;

  document.getElementById('modalSessionLocked').classList.add('hidden');
  sembunyikanErrorLogin();
  switchPage('pageLogin');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function bukaModalKirimJawaban() {
  document.getElementById('navDrawer').classList.remove('open');
  const total = STATE.soalList.length;
  const terjawab = Object.keys(STATE.jawaban).length;
  document.getElementById('subTotalSoal').textContent = total;
  document.getElementById('subAnswered').textContent = terjawab;
  document.getElementById('subUnanswered').textContent = total - terjawab;
  document.getElementById('modalSubmitConfirm').classList.remove('hidden');
}

function masukKeHalamanUjian(res) {
  STATE.phase = 'EXAM';
  STATE.idUjian = res.idUjian;
  STATE.siswa = res.siswa;
  STATE.soalList = res.soal;
  STATE.jawaban = res.jawaban || {};
  STATE.waktuJawab = res.waktuJawab || {};
  STATE.sisaWaktuDetik = res.sisaWaktuDetik;
  STATE.pelanggaran = res.pelanggaran || 0;
  STATE.currentIndex = 0;
  STATE.reachedLastSoal = false;
  STATE.isSubmitting = false;

  document.getElementById('avatarInitial').textContent = res.siswa.nama.charAt(0).toUpperCase();
  document.getElementById('examStudentName').textContent = res.siswa.nama;
  document.getElementById('examStudentClass').textContent = `${res.siswa.kelas} • Absen ${res.siswa.absen}`;
  document.getElementById('violationCount').textContent = STATE.pelanggaran;

  switchPage('pageExam');
  renderGridNomorSoal();
  renderSoalAktif();
  updateProgresUI();
  mulaiTimerMundur();
}

function mulaiTimerMundur() {
  if (STATE.timerInterval) clearInterval(STATE.timerInterval);
  updateTampilanTimer();
  STATE.timerInterval = setInterval(() => {
    if (STATE.phase !== 'EXAM') return clearInterval(STATE.timerInterval);
    STATE.sisaWaktuDetik--;
    updateTampilanTimer();
    if (STATE.sisaWaktuDetik <= 0) {
      clearInterval(STATE.timerInterval);
      showToast('Waktu ujian habis! Mengirim jawaban otomatis...');
      eksekusiKirimUjian('AUTO_TIMEOUT');
    }
  }, 1000);
}

function updateTampilanTimer() {
  const detikTotal = Math.max(0, STATE.sisaWaktuDetik);
  const menit = Math.floor(detikTotal / 60);
  const detik = detikTotal % 60;
  document.getElementById('timerDisplay').textContent = String(menit).padStart(2, '0') + ':' + String(detik).padStart(2, '0');
  document.getElementById('timerBox').classList.toggle('warning', detikTotal <= 300);
}

function renderSoalAktif() {
  const soal = STATE.soalList[STATE.currentIndex];
  if (!soal) return;

  const isLastSoal = STATE.currentIndex === STATE.soalList.length - 1;
  if (isLastSoal) STATE.reachedLastSoal = true;

  document.getElementById('currentQNum').textContent = String(soal.nomor).padStart(2, '0');
  document.getElementById('currentQCategory').textContent = soal.kategori;
  document.getElementById('questionText').textContent = soal.pertanyaan;

  const imgBox = document.getElementById('questionImageBox');
  const imgEl = document.getElementById('questionImage');
  if (soal.gambar && soal.gambar.trim() !== '') {
    tampilkanGambarAman(imgEl, imgBox, soal.gambar.trim());
  } else {
    imgEl.src = '';
    imgBox.classList.add('hidden');
  }

  const container = document.getElementById('optionsContainer');
  container.innerHTML = '';
  const jawabanTerpilih = STATE.jawaban[soal.id] || '';

  ['A', 'B', 'C', 'D', 'E'].forEach(huruf => {
    const div = document.createElement('div');
    div.className = 'option-item' + (jawabanTerpilih === huruf ? ' selected' : '');
    div.innerHTML = `<div class="option-letter">${huruf}</div><div class="option-text">${escapeHtml(soal.pilihan[huruf])}</div>`;
    div.addEventListener('click', () => pilihJawaban(soal.id, huruf));
    container.appendChild(div);
  });

  document.getElementById('btnPrevSoal').disabled = STATE.currentIndex === 0;
  document.getElementById('btnNextSoal').classList.toggle('hidden', isLastSoal);
  document.getElementById('btnSubmitLastSoal').classList.toggle('hidden', !isLastSoal);
  document.getElementById('btnOpenSubmitModal').classList.toggle('hidden', !STATE.reachedLastSoal);

  updateHighlightGridNomor();
}

function pilihJawaban(idSoal, huruf) {
  if (STATE.phase !== 'EXAM' || STATE.isSubmitting) return;
  STATE.jawaban[idSoal] = huruf;
  STATE.waktuJawab[idSoal] = new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Makassar', hour12: false });
  renderSoalAktif();
  updateProgresUI();
  jadwalkanSinkronisasiServer();
}

function jadwalkanSinkronisasiServer() {
  const statusEl = document.getElementById('saveStatusText');
  statusEl.textContent = 'Menyimpan jawaban...';
  statusEl.style.color = '#d97706';

  if (STATE.syncTimeout) clearTimeout(STATE.syncTimeout);
  STATE.syncTimeout = setTimeout(async () => {
    try {
      const res = await callGasApi({
        action: 'simpanJawabanSementara',
        idUjian: STATE.idUjian,
        jawabanObj: STATE.jawaban,
        waktuJawabObj: STATE.waktuJawab
      });
      if (res && res.success) {
        statusEl.textContent = 'Tersimpan otomatis';
        statusEl.style.color = '#16a34a';
        if (typeof res.sisaWaktuDetik === 'number') STATE.sisaWaktuDetik = res.sisaWaktuDetik;
        if (res.expired && !STATE.isSubmitting) eksekusiKirimUjian('AUTO_TIMEOUT');
      }
    } catch (e) {
      statusEl.textContent = 'Menunggu koneksi...';
    }
  }, 800);
}

function renderGridNomorSoal() {
  const grid = document.getElementById('questionNumberGrid');
  grid.innerHTML = '';
  STATE.soalList.forEach((soal, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'num-btn';
    btn.textContent = soal.nomor;
    btn.addEventListener('click', () => {
      STATE.currentIndex = idx;
      renderSoalAktif();
      document.getElementById('navDrawer').classList.remove('open');
    });
    grid.appendChild(btn);
  });
}

function updateHighlightGridNomor() {
  document.querySelectorAll('#questionNumberGrid .num-btn').forEach((btn, idx) => {
    const soal = STATE.soalList[idx];
    btn.classList.toggle('active', idx === STATE.currentIndex);
    btn.classList.toggle('answered', Boolean(STATE.jawaban[soal.id]));
  });
}

function updateProgresUI() {
  const total = STATE.soalList.length;
  const terjawab = Object.keys(STATE.jawaban).length;
  const persen = Math.round((terjawab / total) * 100);
  document.getElementById('progressText').textContent = `${terjawab} / ${total} Soal (${persen}%)`;
  document.getElementById('progressFill').style.width = `${persen}%`;
  document.getElementById('countAnsweredNav').textContent = terjawab;
  document.getElementById('countUnansweredNav').textContent = total - terjawab;
}

async function deteksiPelanggaran(jenis, keterangan) {
  if (STATE.phase !== 'EXAM' || STATE.isSubmitting) return;
  const now = Date.now();
  if (now - STATE.lastCheatTimestamp < 2500) return;
  STATE.lastCheatTimestamp = now;

  STATE.pelanggaran++;
  document.getElementById('violationCount').textContent = STATE.pelanggaran;

  if (STATE.pelanggaran >= APP_CONFIG.maksPelanggaran) {
    STATE.phase = 'LOCKED';
    if (STATE.timerInterval) clearInterval(STATE.timerInterval);
    localStorage.removeItem(STORAGE_KEY);
    document.getElementById('modalCheatWarning').classList.add('hidden');
    document.getElementById('modalSubmitConfirm').classList.add('hidden');
    document.getElementById('modalSessionLocked').classList.remove('hidden');
  } else {
    document.getElementById('modalViolationNum').textContent = STATE.pelanggaran;
    document.getElementById('modalCheatWarning').classList.remove('hidden');
  }

  try {
    await callGasApi({
      action: 'catatPelanggaran',
      idUjian: STATE.idUjian,
      jenisPelanggaran: jenis,
      keterangan: keterangan,
      jawabanTerakhir: STATE.jawaban,
      waktuJawabTerakhir: STATE.waktuJawab
    });
  } catch (e) {}
}

async function eksekusiKirimUjian(alasan) {
  if (STATE.isSubmitting) return;
  STATE.isSubmitting = true;
  if (STATE.timerInterval) clearInterval(STATE.timerInterval);
  if (STATE.syncTimeout) clearTimeout(STATE.syncTimeout);

  showLoading('Mengirim jawaban dan menghitung nilai di server...');
  try {
    const res = await callGasApi({
      action: 'kumpulkanUjian',
      idUjian: STATE.idUjian,
      jawabanObj: STATE.jawaban,
      waktuJawabObj: STATE.waktuJawab,
      alasanSelesai: alasan
    });
    hideLoading();
    if (res && res.success) {
      localStorage.removeItem(STORAGE_KEY);
      tampilkanHalamanHasil(res);
    } else {
      STATE.isSubmitting = false;
      alert((res && res.message) || 'Gagal mengirim jawaban.');
    }
  } catch (err) {
    hideLoading();
    STATE.isSubmitting = false;
    alert('Koneksi terputus saat mengirim jawaban. Silakan klik KIRIM JAWABAN kembali.\nDetail: ' + err.message);
  }
}

function tampilkanHalamanHasil(res) {
  STATE.phase = 'RESULT';
  STATE.hasilData = res;
  STATE.reviewIndex = 0;

  const r = res.ringkasan;
  document.getElementById('resStatusBadge').textContent = r.statusUjian;
  document.getElementById('resExamTitle').textContent = r.namaUjian;
  document.getElementById('resSchoolName').textContent = APP_CONFIG.namaSekolah;
  document.getElementById('resFinalScore').textContent = r.nilaiAkhir;

  document.getElementById('resStudentName').textContent = r.namaSiswa;
  document.getElementById('resClassAbsen').textContent = `${r.kelas} / Absen ${r.nomorAbsen}`;
  document.getElementById('resDate').textContent = r.tanggalUjian;
  document.getElementById('resDuration').textContent = r.waktuPengerjaan;

  document.getElementById('resTotalSoal').textContent = r.jumlahSoal;
  document.getElementById('resCorrectCount').textContent = r.jumlahBenar;
  document.getElementById('resWrongCount').textContent = r.jumlahSalah;
  document.getElementById('resEmptyCount').textContent = r.tidakDijawab;

  document.getElementById('revLegCorrect').textContent = r.jumlahBenar;
  document.getElementById('revLegWrong').textContent = r.jumlahSalah;
  document.getElementById('revLegEmpty').textContent = r.tidakDijawab;

  switchPage('pageResult');
  renderGridNomorPembahasan();
  renderPembahasanAktif();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderGridNomorPembahasan() {
  const grid = document.getElementById('reviewNumberGrid');
  grid.innerHTML = '';
  STATE.hasilData.pembahasan.forEach((item, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'num-btn';
    btn.textContent = item.nomor;
    if (item.statusJawaban === 'BENAR') btn.classList.add('rev-correct');
    else if (item.statusJawaban === 'SALAH') btn.classList.add('rev-wrong');
    else btn.classList.add('rev-empty');
    btn.addEventListener('click', () => { STATE.reviewIndex = idx; renderPembahasanAktif(); });
    grid.appendChild(btn);
  });
}

function renderPembahasanAktif() {
  const item = STATE.hasilData.pembahasan[STATE.reviewIndex];
  if (!item) return;

  document.getElementById('revSoalTitle').textContent = `SOAL ${String(item.nomor).padStart(2, '0')}`;
  const tagEl = document.getElementById('revStatusTag');
  tagEl.textContent = item.statusJawaban;
  tagEl.className = 'status-tag ' + (item.statusJawaban === 'TIDAK DIJAWAB' ? 'KOSONG' : item.statusJawaban);

  const imgBox = document.getElementById('revImageBox');
  const imgEl = document.getElementById('revImage');
  if (item.gambar && item.gambar.trim() !== '') {
    tampilkanGambarAman(imgEl, imgBox, item.gambar.trim());
  } else {
    imgEl.src = '';
    imgBox.classList.add('hidden');
  }

  document.getElementById('revQuestionText').textContent = item.pertanyaan;
  const listEl = document.getElementById('revOptionsList');
  listEl.innerHTML = '';
  ['A', 'B', 'C', 'D', 'E'].forEach(huruf => {
    const div = document.createElement('div');
    div.className = 'rev-opt';
    if (huruf === item.kunciJawaban) div.classList.add('is-key');
    else if (huruf === item.jawabanSiswa && item.jawabanSiswa !== item.kunciJawaban) div.classList.add('is-user-wrong');
    div.innerHTML = `<strong>${huruf}.</strong><span>${escapeHtml(item.pilihan[huruf])}</span>`;
    listEl.appendChild(div);
  });

  document.getElementById('revUserAns').textContent = item.jawabanSiswa || 'Tidak Dijawab';
  document.getElementById('revKeyAns').textContent = item.kunciJawaban;
  document.getElementById('revStatusText').textContent = item.statusJawaban;
  document.getElementById('revExplanationText').textContent = item.pembahasan;

  document.getElementById('btnRevPrev').disabled = STATE.reviewIndex === 0;
  document.getElementById('btnRevNext').disabled = STATE.reviewIndex === STATE.hasilData.pembahasan.length - 1;
  document.querySelectorAll('#reviewNumberGrid .num-btn').forEach((btn, idx) => btn.classList.toggle('active', idx === STATE.reviewIndex));
}

function switchPage(pageId) {
  document.querySelectorAll('.page').forEach(p => { p.classList.add('hidden'); p.classList.remove('active'); });
  const target = document.getElementById(pageId);
  target.classList.remove('hidden');
  target.classList.add('active');
}

function showLoading(msg) {
  document.getElementById('loadingText').textContent = msg || 'Memproses...';
  document.getElementById('loadingOverlay').classList.remove('hidden');
}

function hideLoading() { document.getElementById('loadingOverlay').classList.add('hidden'); }
function tampilkanErrorLogin(msg) { const box = document.getElementById('loginErrorBox'); box.textContent = msg; box.classList.remove('hidden'); }
function sembunyikanErrorLogin() { document.getElementById('loginErrorBox').classList.add('hidden'); }
function showToast(msg) { const toast = document.getElementById('toast'); toast.textContent = msg; toast.classList.remove('hidden'); setTimeout(() => toast.classList.add('hidden'), 3500); }
function escapeHtml(text) {
  if (text === null || text === undefined) return '';
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatDirectImageUrl(url) {
  if (!url) return '';
  const strUrl = String(url).trim();
  const matchPath = strUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (matchPath && matchPath[1]) return 'https://drive.google.com/thumbnail?id=' + matchPath[1] + '&sz=w1000';
  const matchParam = strUrl.match(/drive\.google\.com\/.*[?&]id=([a-zA-Z0-9_-]+)/);
  if (matchParam && matchParam[1]) return 'https://drive.google.com/thumbnail?id=' + matchParam[1] + '&sz=w1000';
  return strUrl;
}

function tampilkanGambarAman(imgEl, boxEl, rawUrl) {
  try {
    const fixedUrl = formatDirectImageUrl(rawUrl);
    imgEl.onerror = function () { imgEl.onerror = null; imgEl.src = 'https://placehold.co/600x240/e2e8f0/475569?text=Gambar+Gagal+Dimuat'; };
    imgEl.src = fixedUrl;
    boxEl.classList.remove('hidden');
  } catch (e) { boxEl.classList.add('hidden'); }
}