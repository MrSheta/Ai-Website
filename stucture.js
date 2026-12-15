const VISITOR_KEY_STORAGE = 'show_achievements_visitor_id';
const IDB_NAME = 'show_your_achievements_db';
const IDB_STORE = 'students';

const state = {
  visitorKey: getOrCreateVisitorKey(),
  students: [],
  activeStudentId: null,
  gridFilter: 'all',
  gridSearch: '',
  profileFilter: 'all',
  profileSearch: '',
  profileLayout: 'unified',
  editingStudentId: null,
  targetStudentIdForAdd: null,
  uploadedAvatarUrl: '',
  pendingArtifact: null,
  serverOnline: true,
};

function getOrCreateVisitorKey() {
  try {
    const existing = localStorage.getItem(VISITOR_KEY_STORAGE);
    if (existing) return existing;
    const created = `visitor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(VISITOR_KEY_STORAGE, created);
    return created;
  } catch {
    return `visitor-${Date.now().toString(36)}`;
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// IndexedDB fallback when opened statically without Express backend
function openIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAllStudents() {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).getAll();
    req.onsuccess = () => resolve((req.result || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
    req.onerror = () => reject(req.error);
  });
}

async function idbPutStudent(student) {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(student);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

async function uploadMediaFile(file) {
  try {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/upload', { method: 'POST', body: formData });
    if (res.ok) {
      return await res.json();
    }
    const errPayload = await res.json().catch(() => null);
    if (errPayload && errPayload.error) {
      throw new Error(errPayload.error);
    }
  } catch (err) {
    if (err instanceof Error && err.message && !err.message.includes('Failed to fetch')) {
      throw err;
    }
  }

  // Fallback for static hosting without Express backend
  const dataUrl = await fileToDataUrl(file);
  return {
    url: dataUrl,
    fileName: file.name,
    mimeType: file.type,
    size: file.size,
  };
}

async function loadStudents() {
  try {
    const res = await fetch('/api/students');
    if (res.ok) {
      const payload = await res.json();
      state.serverOnline = true;
      state.students = Array.isArray(payload.students) ? payload.students : [];
      render();
      return;
    }
  } catch {
    state.serverOnline = false;
  }

  state.serverOnline = false;
  state.students = await idbGetAllStudents().catch(() => []);
  render();
}

function getMyCell() {
  return state.students.find((s) => s.ownerUid === state.visitorKey) || null;
}

function getActiveStudent() {
  if (!state.activeStudentId) return null;
  return state.students.find((s) => s.id === state.activeStudentId) || null;
}

function renderAvatarHtml(student, extraClass = '') {
  const initials = (student.fullName || 'SY')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || 'SY';

  if (student.avatarUrl) {
    return `<img src="${escapeHtml(student.avatarUrl)}" alt="${escapeHtml(student.fullName)}" referrerpolicy="no-referrer" class="avatar-img ${extraClass}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
            <div class="avatar-fallback ${extraClass}" style="display:none;">${escapeHtml(initials)}</div>`;
  }
  return `<div class="avatar-fallback ${extraClass}">${escapeHtml(initials)}</div>`;
}

function renderDirectory() {
  const myCell = getMyCell();

  const topActionBtn = document.getElementById('topPrimaryActionBtn');
  const heroPrimaryBtn = document.getElementById('heroPrimaryBtn');
  const exportBannerBtn = document.getElementById('exportBannerActionBtn');
  topActionBtn.textContent = myCell ? 'Add Achievement' : 'Create My Cell';
  heroPrimaryBtn.textContent = myCell ? 'Upload New Achievement' : 'Create Your Student Cell';
  exportBannerBtn.textContent = myCell ? 'Open My Achievement File' : 'Create My Student Cell';

  // Workspace bar
  const workspaceBar = document.getElementById('workspaceBar');
  if (!myCell) {
    workspaceBar.innerHTML = `
      <button type="button" class="workspace-link" id="wsCreateBtn">+ Create My Student Cell</button>
    `;
    document.getElementById('wsCreateBtn').onclick = () => openStudentModal(null);
  } else {
    workspaceBar.innerHTML = `
      <span class="muted-small">${escapeHtml(myCell.fullName)}</span>
      <span class="sep" aria-hidden="true">·</span>
      <button type="button" class="workspace-link" id="wsOpenFileBtn">Open My File</button>
      <span class="sep" aria-hidden="true">·</span>
      <button type="button" class="workspace-link" id="wsAddAchBtn">+ Add Achievement</button>
    `;
    document.getElementById('wsOpenFileBtn').onclick = () => openStudentProfile(myCell.id);
    document.getElementById('wsAddAchBtn').onclick = () => openAchievementModal(myCell.id);
  }

  // Metrics
  let photoTotal = 0;
  let videoTotal = 0;
  let pdfTotal = 0;
  for (const s of state.students) {
    for (const a of s.achievements || []) {
      if (a.mediaType === 'photo') photoTotal++;
      else if (a.mediaType === 'video') videoTotal++;
      else if (a.mediaType === 'pdf') pdfTotal++;
    }
  }
  document.getElementById('metricStudents').textContent = String(state.students.length);
  document.getElementById('metricPhotos').textContent = String(photoTotal);
  document.getElementById('metricVideos').textContent = String(videoTotal);
  document.getElementById('metricPdfs').textContent = String(pdfTotal);

  // Filter cells
  const q = state.gridSearch.trim().toLowerCase();
  const filtered = state.students.filter((student) => {
    const items = student.achievements || [];
    if (state.gridFilter !== 'all' && !items.some((a) => a.mediaType === state.gridFilter)) {
      return false;
    }
    if (!q) return true;
    const matchStudent =
      (student.fullName || '').toLowerCase().includes(q) ||
      (student.cohort || '').toLowerCase().includes(q) ||
      (student.rollNumber || '').toLowerCase().includes(q);
    const matchAch = items.some(
      (a) =>
        (a.title || '').toLowerCase().includes(q) ||
        (a.category || '').toLowerCase().includes(q)
    );
    return matchStudent || matchAch;
  });

  const gridEl = document.getElementById('studentGrid');
  if (filtered.length === 0) {
    gridEl.innerHTML = `
      <div class="empty-state">
        <h3 class="empty-state-title">${
          state.students.length === 0
            ? 'Be the First to Show Your Achievements'
            : 'No student cells match your search'
        }</h3>
        <p class="empty-state-desc">${
          state.students.length === 0
            ? 'Anyone can enter right away without permission—create your personal student cell and upload your real photos, videos, and PDF documents.'
            : 'Clear your filter or search term to view all published student cells.'
        }</p>
        ${
          state.students.length === 0
            ? `<button type="button" class="btn btn-gold btn-lg" id="emptyCreateBtn">Create My Student Cell</button>`
            : ''
        }
      </div>
    `;
    const emptyBtn = document.getElementById('emptyCreateBtn');
    if (emptyBtn) emptyBtn.onclick = () => openStudentModal(null);
    return;
  }

  gridEl.innerHTML = filtered
    .map((student) => {
      const items = student.achievements || [];
      const photos = items.filter((a) => a.mediaType === 'photo').length;
      const videos = items.filter((a) => a.mediaType === 'video').length;
      const pdfs = items.filter((a) => a.mediaType === 'pdf').length;
      const preview = items.slice(0, 6);
      const extra = Math.max(0, items.length - 6);

      const previewHtml =
        preview.length === 0
          ? `<div class="cell-empty-box">No achievements exported yet.</div>`
          : `<div class="cell-mini-grid">
              ${preview
                .map((item) => {
                  if (item.mediaType === 'photo') {
                    return `<button type="button" class="mini-tile" data-inspect-student="${escapeHtml(student.id)}" data-inspect-item="${escapeHtml(item.id)}" title="${escapeHtml(item.title)}">
                      <img src="${escapeHtml(item.mediaUrl)}" alt="${escapeHtml(item.title)}" referrerpolicy="no-referrer" />
                      <span class="mini-tile-badge">PHOTO</span>
                    </button>`;
                  }
                  if (item.mediaType === 'video') {
                    return `<button type="button" class="mini-tile" data-inspect-student="${escapeHtml(student.id)}" data-inspect-item="${escapeHtml(item.id)}" title="${escapeHtml(item.title)}">
                      <div class="mini-tile-card">
                        <span class="mono-kicker">VIDEO ▶</span>
                        <span class="mini-tile-title">${escapeHtml(item.title)}</span>
                      </div>
                    </button>`;
                  }
                  return `<button type="button" class="mini-tile" data-inspect-student="${escapeHtml(student.id)}" data-inspect-item="${escapeHtml(item.id)}" title="${escapeHtml(item.title)}">
                    <div class="mini-tile-card">
                      <span class="mono-kicker">PDF</span>
                      <span class="mini-tile-title">${escapeHtml(item.title)}</span>
                    </div>
                  </button>`;
                })
                .join('')}
            </div>`;

      return `
        <article class="student-cell">
          <div>
            <div class="cell-header">
              ${renderAvatarHtml(student)}
              <div class="cell-identity">
                <div class="mono-kicker">${escapeHtml(student.rollNumber)}</div>
                <h3 class="cell-name">${escapeHtml(student.fullName)}</h3>
                <p class="cell-sub">${escapeHtml(student.cohort)}</p>
                ${
                  student.featuredHonor
                    ? `<p class="cell-honor">${escapeHtml(student.featuredHonor)}</p>`
                    : ''
                }
              </div>
            </div>

            <div class="hairline-divider"></div>

            <div class="cell-exports-head">
              <span>Exported Achievement Cell</span>
              <span class="mono-kicker">${items.length} ${items.length === 1 ? 'item' : 'items'}</span>
            </div>

            ${previewHtml}

            <div class="cell-counts">
              <span>${photos} ${photos === 1 ? 'Photo' : 'Photos'}</span>
              <span aria-hidden="true">·</span>
              <span>${videos} ${videos === 1 ? 'Video' : 'Videos'}</span>
              <span aria-hidden="true">·</span>
              <span>${pdfs} ${pdfs === 1 ? 'PDF' : 'PDFs'}</span>
              ${extra > 0 ? `<span aria-hidden="true">·</span><span style="color:#d4af37;">+${extra} more</span>` : ''}
            </div>
          </div>

          <div class="cell-footer">
            <button type="button" class="btn btn-gold" data-open-profile="${escapeHtml(student.id)}">Open File Grid →</button>
            <button type="button" class="btn btn-outline" data-export-student="${escapeHtml(student.id)}">Export File</button>
          </div>
        </article>
      `;
    })
    .join('');

  gridEl.querySelectorAll('[data-open-profile]').forEach((btn) => {
    btn.addEventListener('click', () => openStudentProfile(btn.getAttribute('data-open-profile')));
  });
  gridEl.querySelectorAll('[data-export-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = state.students.find((s) => s.id === btn.getAttribute('data-export-student'));
      if (target) exportStudentArchiveFile(target);
    });
  });
  gridEl.querySelectorAll('[data-inspect-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.getAttribute('data-inspect-student');
      const iid = btn.getAttribute('data-inspect-item');
      const st = state.students.find((s) => s.id === sid);
      const it = st?.achievements?.find((a) => a.id === iid);
      if (st && it) openLightbox(st, it);
    });
  });
}

function renderProfileArtifactCard(student, item, canEdit) {
  let stageHtml = '';
  if (item.mediaType === 'photo') {
    stageHtml = `
      <div class="artifact-photo-wrap">
        <img src="${escapeHtml(item.mediaUrl)}" alt="${escapeHtml(item.title)}" referrerpolicy="no-referrer" data-inspect-item="${escapeHtml(item.id)}" />
        <span class="mini-tile-badge">PHOTO</span>
      </div>
    `;
  } else if (item.mediaType === 'video') {
    stageHtml = `
      <div class="artifact-video-wrap">
        <video src="${escapeHtml(item.mediaUrl)}" controls playsinline preload="metadata" aria-label="${escapeHtml(item.title)}"></video>
      </div>
    `;
  } else {
    stageHtml = `
      <div class="artifact-pdf-wrap">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="mono-kicker">PDF DOCUMENT</span>
          <span class="mono-kicker">${formatBytes(item.fileSizeBytes)}</span>
        </div>
        <div class="pdf-sheet-preview">
          <div class="pdf-bar-gold"></div>
          <div class="pdf-bar-line"></div>
          <div class="pdf-bar-line" style="width:85%;"></div>
          <p class="muted-small" style="margin-top:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(item.fileName)}</p>
        </div>
        <div class="pdf-actions-row">
          <button type="button" class="btn btn-gold" data-inspect-item="${escapeHtml(item.id)}">Read PDF</button>
          <a href="${escapeHtml(item.mediaUrl)}" download="${escapeHtml(item.fileName)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline">↓</a>
        </div>
      </div>
    `;
  }

  return `
    <article class="artifact-card">
      <div>
        ${stageHtml}
        <div class="artifact-body">
          <div class="mono-kicker">${escapeHtml(item.category)} · ${escapeHtml(item.achievedDate)} · ${formatBytes(item.fileSizeBytes)}</div>
          <h3 class="artifact-title">${escapeHtml(item.title)}</h3>
          <p class="artifact-desc">${escapeHtml(item.description || 'Verified achievement artifact stored in student dossier.')}</p>
        </div>
      </div>
      <div class="artifact-footer">
        <button type="button" class="workspace-link" data-inspect-item="${escapeHtml(item.id)}">
          ${item.mediaType === 'pdf' ? 'Open Document Viewer' : item.mediaType === 'video' ? 'Open Cinema View' : 'Inspect Full Photo'}
        </button>
        ${
          canEdit
            ? `<button type="button" class="delete-btn no-print" data-delete-ach="${escapeHtml(item.id)}">Remove</button>`
            : ''
        }
      </div>
    </article>
  `;
}

function renderProfile() {
  const student = getActiveStudent();
  if (!student) return;

  const canEdit = student.ownerUid === state.visitorKey;
  document.getElementById('editProfileBtn').classList.toggle('hidden', !canEdit);
  document.getElementById('profileAddAchBtn').classList.toggle('hidden', !canEdit);

  const items = student.achievements || [];
  const photos = items.filter((a) => a.mediaType === 'photo');
  const videos = items.filter((a) => a.mediaType === 'video');
  const pdfs = items.filter((a) => a.mediaType === 'pdf');

  document.getElementById('profileMasthead').innerHTML = `
    <div class="profile-head-row">
      <div class="profile-identity">
        ${renderAvatarHtml(student, 'avatar-lg')}
        <div>
          <div class="mono-kicker">${escapeHtml(student.rollNumber)} · ${escapeHtml(student.cohort)}</div>
          <h1 class="profile-name">${escapeHtml(student.fullName)}</h1>
          ${student.featuredHonor ? `<p class="cell-honor">${escapeHtml(student.featuredHonor)}</p>` : ''}
          ${student.bio ? `<p class="profile-bio">${escapeHtml(student.bio)}</p>` : ''}
        </div>
      </div>
    </div>

    <div class="profile-stats-strip">
      <div class="metric-card">
        <div class="metric-value">${items.length}</div>
        <div class="metric-label">Total Exported Items</div>
      </div>
      <div class="metric-card">
        <div class="metric-value">${photos.length}</div>
        <div class="metric-label">Exhibition Photos</div>
      </div>
      <div class="metric-card">
        <div class="metric-value">${videos.length}</div>
        <div class="metric-label">Embedded Videos</div>
      </div>
      <div class="metric-card">
        <div class="metric-value">${pdfs.length}</div>
        <div class="metric-label">PDF Documents</div>
      </div>
    </div>
  `;

  const pTabs = document.getElementById('profileMediaTabs');
  pTabs.querySelector('[data-pfilter="all"]').textContent = `All (${items.length})`;
  pTabs.querySelector('[data-pfilter="photo"]').textContent = `Photos (${photos.length})`;
  pTabs.querySelector('[data-pfilter="video"]').textContent = `Videos (${videos.length})`;
  pTabs.querySelector('[data-pfilter="pdf"]').textContent = `PDFs (${pdfs.length})`;

  const q = state.profileSearch.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (state.profileFilter !== 'all' && item.mediaType !== state.profileFilter) return false;
    if (!q) return true;
    return (
      (item.title || '').toLowerCase().includes(q) ||
      (item.category || '').toLowerCase().includes(q) ||
      (item.description || '').toLowerCase().includes(q) ||
      (item.fileName || '').toLowerCase().includes(q)
    );
  });

  const container = document.getElementById('profileMediaContainer');
  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="margin-top:32px;">
        <h3 class="empty-state-title">No matching artifacts in this file</h3>
        <p class="empty-state-desc">Upload a photo, video, or PDF document or adjust your search filter.</p>
      </div>
    `;
    return;
  }

  if (state.profileLayout === 'unified') {
    container.innerHTML = `<div class="media-grid">${filtered
      .map((item) => renderProfileArtifactCard(student, item, canEdit))
      .join('')}</div>`;
  } else {
    const groups = [
      { type: 'photo', title: '01. Photos & Visual Plates' },
      { type: 'video', title: '02. Embedded Videos' },
      { type: 'pdf', title: '03. PDF Documents' },
    ];
    container.innerHTML = groups
      .map((g) => {
        const list = filtered.filter((i) => i.mediaType === g.type);
        if (list.length === 0) return '';
        return `
          <section class="group-section">
            <div class="group-heading-row">
              <h2 class="group-heading">${g.title}</h2>
              <span class="mono-kicker">${list.length} ${list.length === 1 ? 'file' : 'files'}</span>
            </div>
            <div class="media-grid">
              ${list.map((item) => renderProfileArtifactCard(student, item, canEdit)).join('')}
            </div>
          </section>
        `;
      })
      .join('');
  }

  container.querySelectorAll('[data-inspect-item]').forEach((el) => {
    el.addEventListener('click', () => {
      const item = items.find((a) => a.id === el.getAttribute('data-inspect-item'));
      if (item) openLightbox(student, item);
    });
  });

  container.querySelectorAll('[data-delete-ach]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const achId = btn.getAttribute('data-delete-ach');
      if (btn.getAttribute('data-confirmed') !== 'true') {
        btn.setAttribute('data-confirmed', 'true');
        btn.textContent = 'Confirm Delete';
        btn.style.color = '#f87171';
        return;
      }
      await deleteAchievement(student.id, achId);
    });
  });
}

function render() {
  const active = getActiveStudent();
  document.getElementById('directoryView').classList.toggle('hidden', Boolean(active));
  document.getElementById('profileView').classList.toggle('hidden', !active);

  if (active) {
    renderProfile();
  } else {
    renderDirectory();
  }
}

function openStudentProfile(studentId) {
  state.activeStudentId = studentId;
  state.profileFilter = 'all';
  state.profileSearch = '';
  document.getElementById('profileSearchInput').value = '';
  updateActiveTab('#profileMediaTabs', 'data-pfilter', 'all');
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function openStudentModal(studentToEdit) {
  state.editingStudentId = studentToEdit ? studentToEdit.id : null;
  document.getElementById('studentModalTitle').textContent = studentToEdit
    ? 'Edit Student File'
    : 'Create Student Cell';
  document.getElementById('saveStudentBtn').textContent = studentToEdit
    ? 'Save Changes'
    : 'Create Student Cell';

  document.getElementById('inputFullName').value = studentToEdit?.fullName || '';
  document.getElementById('inputRollNumber').value =
    studentToEdit?.rollNumber || `AF-2026-${Math.floor(100 + Math.random() * 899)}`;
  document.getElementById('inputCohort').value = studentToEdit?.cohort || 'Class of 2026';
  document.getElementById('inputHonor').value = studentToEdit?.featuredHonor || '';
  document.getElementById('inputBio').value = studentToEdit?.bio || '';
  state.uploadedAvatarUrl = studentToEdit?.avatarUrl || '';
  document.getElementById('avatarStatusText').textContent = state.uploadedAvatarUrl ? 'Portrait ready' : '';
  document.getElementById('studentFormError').classList.add('hidden');
  openModal('studentModal');
}

function openAchievementModal(studentId) {
  const st = state.students.find((s) => s.id === studentId);
  if (!st) return;
  state.targetStudentIdForAdd = studentId;
  state.pendingArtifact = null;
  document.getElementById('achModalStudentName').textContent = st.fullName;
  document.getElementById('inputAchTitle').value = '';
  document.getElementById('inputAchCategory').value = 'Research & Honors';
  document.getElementById('inputAchDate').value = new Date().toISOString().slice(0, 10);
  document.getElementById('inputAchDesc').value = '';
  document.getElementById('inputMediaFile').value = '';
  document.getElementById('mediaUploadLabel').textContent =
    'Choose a Photo (.jpg, .png), Video (.mp4, .webm), or PDF (.pdf)';
  document.getElementById('mediaUploadMeta').classList.add('hidden');
  document.getElementById('achFormError').classList.add('hidden');
  document.getElementById('saveAchBtn').disabled = true;
  openModal('achievementModal');
}

function openLightbox(student, item) {
  document.getElementById('lightboxKicker').textContent = `${student.fullName} · ${item.category} · ${item.achievedDate}`;
  document.getElementById('lightboxTitle').textContent = item.title;
  document.getElementById('lightboxDesc').textContent = item.description || 'Verified student achievement artifact.';
  document.getElementById('lightboxFileInfo').textContent = `${item.fileName} · ${formatBytes(item.fileSizeBytes)}`;

  const dl = document.getElementById('lightboxDownloadBtn');
  dl.href = item.mediaUrl;
  dl.download = item.fileName;

  const vp = document.getElementById('lightboxViewport');
  if (item.mediaType === 'photo') {
    vp.innerHTML = `<img src="${escapeHtml(item.mediaUrl)}" alt="${escapeHtml(item.title)}" referrerpolicy="no-referrer" />`;
  } else if (item.mediaType === 'video') {
    vp.innerHTML = `<video src="${escapeHtml(item.mediaUrl)}" controls playsinline autoplay></video>`;
  } else {
    vp.innerHTML = `<iframe src="${escapeHtml(item.mediaUrl)}" title="${escapeHtml(item.title)}"></iframe>`;
  }
  openModal('lightboxModal');
}

async function deleteAchievement(studentId, achId) {
  if (state.serverOnline) {
    await fetch(
      `/api/students/${encodeURIComponent(studentId)}/achievements/${encodeURIComponent(achId)}?ownerUid=${encodeURIComponent(state.visitorKey)}`,
      { method: 'DELETE' }
    );
    await loadStudents();
    return;
  }

  const st = state.students.find((s) => s.id === studentId);
  if (!st) return;
  st.achievements = (st.achievements || []).filter((a) => a.id !== achId);
  await idbPutStudent(st);
  render();
}

async function exportStudentArchiveFile(student) {
  const items = student.achievements || [];
  const photos = items.filter((a) => a.mediaType === 'photo');
  const videos = items.filter((a) => a.mediaType === 'video');
  const pdfs = items.filter((a) => a.mediaType === 'pdf');

  const resolveUrl = (url) => {
    if (!url) return '';
    if (url.startsWith('http') || url.startsWith('data:')) return url;
    return `${window.location.origin}${url.startsWith('/') ? '' : '/'}${url}`;
  };

  const cardsHtml = items
    .map((item) => {
      const absUrl = resolveUrl(item.mediaUrl);
      let mediaBox = '';
      if (item.mediaType === 'photo') {
        mediaBox = `<div class="media-box"><img src="${escapeHtml(absUrl)}" alt="${escapeHtml(item.title)}" /></div>`;
      } else if (item.mediaType === 'video') {
        mediaBox = `<div class="media-box video-box">
          <div class="media-label">EMBEDDED VIDEO</div>
          <p class="file-ref">${escapeHtml(item.fileName)} · ${formatBytes(item.fileSizeBytes)}</p>
          <video controls src="${escapeHtml(absUrl)}" style="width:100%;border-radius:8px;margin-top:8px;"></video>
        </div>`;
      } else {
        mediaBox = `<div class="media-box pdf-box">
          <div class="media-label">PDF DOCUMENT</div>
          <p class="file-ref">${escapeHtml(item.fileName)} · ${formatBytes(item.fileSizeBytes)}</p>
          <a class="btn-gold" href="${escapeHtml(absUrl)}" target="_blank" rel="noopener noreferrer">Open / Download PDF</a>
        </div>`;
      }
      return `
        <article class="card">
          ${mediaBox}
          <div class="card-body">
            <div class="meta">${escapeHtml(item.mediaType.toUpperCase())} · ${escapeHtml(item.category)} · ${escapeHtml(item.achievedDate)}</div>
            <h3>${escapeHtml(item.title)}</h3>
            <p>${escapeHtml(item.description || 'Verified student achievement artifact.')}</p>
          </div>
        </article>
      `;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(student.fullName)} — Complete Achievement File</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #050505; color: #f5f2ea; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; line-height: 1.6; padding: 48px 24px; }
    .container { max-width: 1120px; margin: 0 auto; }
    .header { display: flex; flex-wrap: wrap; align-items: center; gap: 24px; padding-bottom: 28px; border-bottom: 1px solid rgba(212, 175, 55, 0.28); margin-bottom: 32px; }
    .avatar { width: 100px; height: 100px; border-radius: 12px; object-fit: cover; border: 1px solid rgba(212, 175, 55, 0.5); }
    .crest { color: #d4af37; font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; margin-bottom: 8px; }
    h1 { font-family: Georgia, serif; font-size: 38px; color: #f8e7b0; }
    .sub { color: #b5b2a8; margin-top: 6px; font-size: 14px; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 16px; margin-bottom: 36px; }
    .stat { background: #0e0e12; border: 1px solid rgba(212, 175, 55, 0.22); border-radius: 12px; padding: 18px; }
    .stat-num { font-size: 28px; font-weight: 600; color: #f5e199; font-variant-numeric: tabular-nums; }
    .stat-label { font-size: 12px; color: #9c998f; margin-top: 4px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 24px; }
    .card { background: #0e0e12; border: 1px solid rgba(212, 175, 55, 0.22); border-radius: 14px; overflow: hidden; }
    .media-box img { width: 100%; height: 210px; object-fit: cover; display: block; }
    .video-box, .pdf-box { padding: 20px; }
    .media-label { font-size: 11px; letter-spacing: 0.12em; color: #d4af37; font-weight: 600; }
    .file-ref { font-size: 12px; color: #c7c3b8; margin: 8px 0; }
    .btn-gold { display: inline-block; padding: 8px 16px; border-radius: 8px; background: #d4af37; color: #050505; font-weight: 600; font-size: 13px; text-decoration: none; }
    .card-body { padding: 20px; }
    .meta { font-size: 12px; color: #d4af37; margin-bottom: 8px; }
    .card-body h3 { font-family: Georgia, serif; font-size: 21px; margin-bottom: 8px; }
    .card-body p { font-size: 14px; color: #b5b2a8; }
  </style>
</head>
<body>
  <div class="container">
    <header class="header">
      ${student.avatarUrl ? `<img class="avatar" src="${escapeHtml(resolveUrl(student.avatarUrl))}" alt="${escapeHtml(student.fullName)}" />` : ''}
      <div>
        <div class="crest">Show Your Achievements · Student Dossier</div>
        <h1>${escapeHtml(student.fullName)}</h1>
        <div class="sub">${escapeHtml([student.cohort, student.rollNumber].filter(Boolean).join(' · '))}</div>
        ${student.bio ? `<p class="sub" style="margin-top:10px;color:#d4d1c8;">${escapeHtml(student.bio)}</p>` : ''}
      </div>
    </header>
    <section class="stats">
      <div class="stat"><div class="stat-num">${items.length}</div><div class="stat-label">Total Artifacts</div></div>
      <div class="stat"><div class="stat-num">${photos.length}</div><div class="stat-label">Photos</div></div>
      <div class="stat"><div class="stat-num">${videos.length}</div><div class="stat-label">Videos</div></div>
      <div class="stat"><div class="stat-num">${pdfs.length}</div><div class="stat-label">PDFs</div></div>
    </section>
    <section class="grid">${cardsHtml}</section>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = student.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'student';
  a.href = blobUrl;
  a.download = `${slug}-achievements-file.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
}

function updateActiveTab(containerSelector, attrName, value) {
  document.querySelectorAll(`${containerSelector} .tab-btn`).forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute(attrName) === value);
  });
}

function wireEvents() {
  document.getElementById('brandHomeLink').addEventListener('click', (e) => {
    e.preventDefault();
    state.activeStudentId = null;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.addEventListener('click', () => {
      state.activeStudentId = null;
      render();
    });
  });

  const handlePrimaryAction = () => {
    const myCell = getMyCell();
    if (!myCell) openStudentModal(null);
    else openAchievementModal(myCell.id);
  };

  document.getElementById('topPrimaryActionBtn').addEventListener('click', handlePrimaryAction);
  document.getElementById('heroPrimaryBtn').addEventListener('click', handlePrimaryAction);

  const handleMyFile = () => {
    const myCell = getMyCell();
    if (myCell) openStudentProfile(myCell.id);
    else openStudentModal(null);
  };
  document.getElementById('navMyFileBtn').addEventListener('click', handleMyFile);
  document.getElementById('exportBannerActionBtn').addEventListener('click', handleMyFile);

  document.getElementById('backToGridBtn').addEventListener('click', () => {
    state.activeStudentId = null;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.getElementById('editProfileBtn').addEventListener('click', () => {
    const st = getActiveStudent();
    if (st) openStudentModal(st);
  });

  document.getElementById('profileAddAchBtn').addEventListener('click', () => {
    if (state.activeStudentId) openAchievementModal(state.activeStudentId);
  });

  document.getElementById('printProfileBtn').addEventListener('click', () => window.print());
  document.getElementById('exportProfileBtn').addEventListener('click', () => {
    const st = getActiveStudent();
    if (st) exportStudentArchiveFile(st);
  });

  // Grid tabs & search
  document.querySelectorAll('#gridMediaTabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.gridFilter = btn.getAttribute('data-filter');
      updateActiveTab('#gridMediaTabs', 'data-filter', state.gridFilter);
      renderDirectory();
    });
  });

  document.getElementById('gridSearchInput').addEventListener('input', (e) => {
    state.gridSearch = e.target.value;
    renderDirectory();
  });

  // Profile tabs, layout, search
  document.querySelectorAll('#profileMediaTabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.profileFilter = btn.getAttribute('data-pfilter');
      updateActiveTab('#profileMediaTabs', 'data-pfilter', state.profileFilter);
      renderProfile();
    });
  });

  document.querySelectorAll('#profileLayoutTabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.profileLayout = btn.getAttribute('data-layout');
      updateActiveTab('#profileLayoutTabs', 'data-layout', state.profileLayout);
      renderProfile();
    });
  });

  document.getElementById('profileSearchInput').addEventListener('input', (e) => {
    state.profileSearch = e.target.value;
    renderProfile();
  });

  // Modal close buttons & backdrop click
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal('lightboxModal');
      closeModal('studentModal');
      closeModal('achievementModal');
    }
  });

  // Avatar file upload
  document.getElementById('inputAvatarFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    document.getElementById('avatarUploadText').textContent = 'Uploading...';
    try {
      const res = await uploadMediaFile(file);
      state.uploadedAvatarUrl = res.url;
      document.getElementById('avatarStatusText').textContent = 'Portrait ready';
    } catch (err) {
      const errEl = document.getElementById('studentFormError');
      errEl.textContent = err instanceof Error ? err.message : 'Upload failed.';
      errEl.classList.remove('hidden');
    } finally {
      document.getElementById('avatarUploadText').textContent = 'Upload Portrait';
    }
  });

  // Student form submit
  document.getElementById('studentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('studentFormError');
    errEl.classList.add('hidden');

    const fullName = document.getElementById('inputFullName').value.trim();
    const rollNumber = document.getElementById('inputRollNumber').value.trim();
    const cohort = document.getElementById('inputCohort').value.trim();
    const featuredHonor = document.getElementById('inputHonor').value.trim();
    const bio = document.getElementById('inputBio').value.trim();

    if (!fullName || !rollNumber || !cohort) {
      errEl.textContent = 'Please fill in your name, cohort, and student ID.';
      errEl.classList.remove('hidden');
      return;
    }

    const saveBtn = document.getElementById('saveStudentBtn');
    saveBtn.disabled = true;
    try {
      if (state.editingStudentId) {
        if (state.serverOnline) {
          const res = await fetch(`/api/students/${encodeURIComponent(state.editingStudentId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ownerUid: state.visitorKey,
              fullName,
              rollNumber,
              cohort,
              featuredHonor,
              bio,
              avatarUrl: state.uploadedAvatarUrl,
            }),
          });
          if (!res.ok) throw new Error('Unable to update student cell.');
        } else {
          const st = state.students.find((s) => s.id === state.editingStudentId);
          if (st) {
            Object.assign(st, { fullName, rollNumber, cohort, featuredHonor, bio, avatarUrl: state.uploadedAvatarUrl });
            await idbPutStudent(st);
          }
        }
      } else {
        if (state.serverOnline) {
          const res = await fetch('/api/students', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ownerUid: state.visitorKey,
              fullName,
              discipline: '',
              rollNumber,
              cohort,
              featuredHonor,
              bio,
              avatarUrl: state.uploadedAvatarUrl,
            }),
          });
          const payload = await res.json();
          if (!res.ok) throw new Error(payload.error || 'Unable to create student cell.');
          state.activeStudentId = payload.student.id;
        } else {
          const newStudent = {
            id: `student-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
            ownerUid: state.visitorKey,
            fullName,
            discipline: '',
            rollNumber,
            cohort,
            featuredHonor,
            bio,
            avatarUrl: state.uploadedAvatarUrl,
            createdAt: Date.now(),
            achievements: [],
          };
          await idbPutStudent(newStudent);
          state.activeStudentId = newStudent.id;
        }
      }

      closeModal('studentModal');
      await loadStudents();
    } catch (err) {
      errEl.textContent = err instanceof Error ? err.message : 'Could not save student cell.';
      errEl.classList.remove('hidden');
    } finally {
      saveBtn.disabled = false;
    }
  });

  // Achievement file input
  document.getElementById('inputMediaFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const errEl = document.getElementById('achFormError');
    errEl.classList.add('hidden');
    document.getElementById('mediaUploadLabel').textContent = 'Uploading file...';

    try {
      const uploaded = await uploadMediaFile(file);
      const mime = uploaded.mimeType || file.type;
      const fileName = uploaded.fileName || file.name;
      const mediaType = mime.startsWith('video/')
        ? 'video'
        : mime === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')
        ? 'pdf'
        : 'photo';

      state.pendingArtifact = {
        mediaType,
        mediaUrl: uploaded.url,
        fileName,
        fileSizeBytes: uploaded.size || file.size,
      };

      document.getElementById('mediaUploadLabel').textContent = fileName;
      const metaEl = document.getElementById('mediaUploadMeta');
      metaEl.textContent = `${mediaType.toUpperCase()} · ${formatBytes(state.pendingArtifact.fileSizeBytes)}`;
      metaEl.classList.remove('hidden');

      const titleEl = document.getElementById('inputAchTitle');
      if (!titleEl.value.trim()) {
        titleEl.value = fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 120);
      }
      document.getElementById('saveAchBtn').disabled = false;
    } catch (err) {
      document.getElementById('mediaUploadLabel').textContent =
        'Choose a Photo (.jpg, .png), Video (.mp4, .webm), or PDF (.pdf)';
      errEl.textContent = err instanceof Error ? err.message : 'File upload failed.';
      errEl.classList.remove('hidden');
    }
  });

  // Achievement form submit
  document.getElementById('achievementForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('achFormError');
    errEl.classList.add('hidden');
    if (!state.pendingArtifact || !state.targetStudentIdForAdd) {
      errEl.textContent = 'Please upload a photo, video, or PDF file first.';
      errEl.classList.remove('hidden');
      return;
    }

    const title = document.getElementById('inputAchTitle').value.trim();
    const category = document.getElementById('inputAchCategory').value.trim() || 'Achievement';
    const achievedDate = document.getElementById('inputAchDate').value;
    const description = document.getElementById('inputAchDesc').value.trim();

    const saveBtn = document.getElementById('saveAchBtn');
    saveBtn.disabled = true;
    try {
      if (state.serverOnline) {
        const res = await fetch(
          `/api/students/${encodeURIComponent(state.targetStudentIdForAdd)}/achievements`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ownerUid: state.visitorKey,
              title,
              category,
              achievedDate,
              description,
              ...state.pendingArtifact,
            }),
          }
        );
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.error || 'Could not save achievement.');
      } else {
        const st = state.students.find((s) => s.id === state.targetStudentIdForAdd);
        if (st) {
          st.achievements = st.achievements || [];
          st.achievements.unshift({
            id: `ach-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
            studentId: st.id,
            ownerUid: state.visitorKey,
            title,
            category,
            achievedDate,
            description,
            ...state.pendingArtifact,
          });
          await idbPutStudent(st);
        }
      }

      closeModal('achievementModal');
      await loadStudents();
    } catch (err) {
      errEl.textContent = err instanceof Error ? err.message : 'Unable to save achievement.';
      errEl.classList.remove('hidden');
    } finally {
      saveBtn.disabled = false;
    }
  });
}

wireEvents();
loadStudents();