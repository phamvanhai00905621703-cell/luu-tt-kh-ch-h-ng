        // === DATABASE (localStorage + Supabase Cloud) ===
        let supabaseClient = null;
        let realtimeChannel = null;
        let dashboardChart = null;
        let _savingLock = false; // Prevent double-click saves

        function load(key) {
            try {
                const d = localStorage.getItem('lb_' + key);
                if (!d) return [];
                const parsed = JSON.parse(d);
                if (Array.isArray(parsed)) {
                    parsed.forEach(item => {
                        if (item) {
                            if (item.hasOwnProperty('id') && item.id !== null && item.id !== '') {
                                const num = Number(item.id);
                                if (!isNaN(num)) item.id = num;
                            }
                            if (item.hasOwnProperty('customerId') && item.customerId !== null && item.customerId !== '') {
                                const num = Number(item.customerId);
                                if (!isNaN(num)) item.customerId = num;
                            }
                            if (item.hasOwnProperty('serviceId') && item.serviceId !== null && item.serviceId !== '') {
                                const num = Number(item.serviceId);
                                if (!isNaN(num)) item.serviceId = num;
                            }
                        }
                    });
                    return parsed;
                }
                return [];
            } catch (e) {
                return [];
            }
        }
        // --- Đồng bộ theo từng bản ghi (xem js/sync-merge.js) ---
        const SYNC_KEYS = ['customers', 'services', 'history', 'sessionLogs', 'appointments'];
        let _inSeed = false; // true khi đang tạo dữ liệu mẫu
        let _pushChain = Promise.resolve(); // xếp hàng các lần đồng bộ, tránh chạy chồng
        const _ownWrites = new Set(); // updated_at do chính máy này ghi (bỏ qua echo realtime)

        function loadTomb(key) {
            try { return JSON.parse(localStorage.getItem('lb_tomb_' + key)) || {}; } catch (e) { return {}; }
        }
        function setTomb(key, tomb) {
            localStorage.setItem('lb_tomb_' + key, JSON.stringify(tomb || {}));
        }
        function cloudOn() {
            return !!supabaseClient && localStorage.getItem('lb_cloud_enabled') === 'true';
        }

        function save(key, data) {
            const now = new Date().toISOString();
            const st = SyncMerge.stamp(load(key), data, loadTomb(key), now);
            localStorage.setItem('lb_' + key, JSON.stringify(st.arr));
            setTomb(key, st.tomb);
            if (!_inSeed) localStorage.removeItem('lb_seed_only');
            if (cloudOn()) queueReconcile(key, false);
        }

        function queueReconcile(key, notify) {
            _pushChain = _pushChain
                .then(() => reconcileKey(key, notify))
                .catch(err => {
                    console.error('Lỗi đồng bộ Cloud cho ' + key + ':', err);
                    updateCloudStatus('error', 'Lỗi đồng bộ');
                });
            return _pushChain;
        }

        async function fetchCloud(key) {
            const { data, error } = await supabaseClient
                .from('spa_data').select('key, value, updated_at').in('key', [key, key + '__tomb']);
            if (error) throw error;
            const out = { exists: false, arr: [], tomb: {}, updated: null };
            (data || []).forEach(r => {
                if (r.key === key) { out.exists = true; out.arr = Array.isArray(r.value) ? r.value : []; out.updated = r.updated_at; }
                else out.tomb = (r.value && typeof r.value === 'object') ? r.value : {};
            });
            return out;
        }

        async function writeCloud(key, arr, tomb) {
            const now = new Date().toISOString();
            _ownWrites.add(now);
            setTimeout(() => _ownWrites.delete(now), 60000);
            const { error } = await supabaseClient.from('spa_data').upsert([
                { key: key, value: arr, updated_at: now },
                { key: key + '__tomb', value: tomb || {}, updated_at: now }
            ]);
            if (error) throw error;
            localStorage.setItem('lb_sync_time_' + key, now);
        }

        function applyLocal(key, arr, tomb) {
            localStorage.setItem('lb_' + key, JSON.stringify(arr));
            setTomb(key, tomb);
        }

        function refreshActivePage() {
            if (document.querySelector('.modal.active')) return; // đang nhập form, không làm mất dữ liệu đang gõ
            const activePage = document.querySelector('.nav-item.active');
            if (activePage) go(activePage.dataset.page);
        }

        // Gộp máy này với Cloud cho một loại dữ liệu, rồi ghi lại bên nào còn thiếu.
        async function reconcileKey(key, notify) {
            const cloud = await fetchCloud(key);
            const localArr = load(key), localTomb = loadTomb(key);
            const now = new Date().toISOString();
            const m = SyncMerge.merge(localArr, localTomb, cloud.arr, cloud.tomb, now);
            let changedLocal = false;
            if (!SyncMerge.sameState(m.arr, m.tomb, localArr, localTomb)) {
                applyLocal(key, m.arr, m.tomb);
                changedLocal = true;
            }
            if (!cloud.exists || !SyncMerge.sameState(m.arr, m.tomb, cloud.arr, cloud.tomb)) {
                await writeCloud(key, m.arr, m.tomb);
            } else {
                localStorage.setItem('lb_sync_time_' + key, now);
            }
            updateCloudStatus('connected');
            if (changedLocal) {
                refreshActivePage();
                if (notify) toast(`Đồng bộ dữ liệu [${translateKey(key)}] từ máy khác!`);
            }
        }

        function cloudConfig() {
            const cfg = window.LB_CONFIG || {};
            const url = localStorage.getItem('lb_supabase_url') || cfg.supabaseUrl || '';
            const key = localStorage.getItem('lb_supabase_key') || cfg.supabaseKey || '';
            const flag = localStorage.getItem('lb_cloud_enabled');
            const enabled = flag === 'true' || (flag === null && !!(cfg.supabaseUrl && cfg.supabaseKey));
            return { enabled, url, key };
        }

        async function initSupabase() {
            const cfg = cloudConfig();
            if (!cfg.enabled || !cfg.url || !cfg.key) {
                updateCloudStatus('disabled');
                return;
            }

            if (typeof supabase === 'undefined') {
                updateCloudStatus('error', 'Lỗi tải thư viện Cloud');
                return;
            }

            updateCloudStatus('connecting');

            try {
                supabaseClient = supabase.createClient(cfg.url, cfg.key);
                const { error } = await supabaseClient.from('spa_data').select('key').limit(1);
                if (error) throw error;

                localStorage.setItem('lb_cloud_enabled', 'true');
                localStorage.setItem('lb_supabase_url', cfg.url);
                localStorage.setItem('lb_supabase_key', cfg.key);

                await syncDownAll();
                updateCloudStatus('connected');
                subscribeToChanges();
            } catch (e) {
                console.error(e);
                updateCloudStatus('error', 'Không thể kết nối Cloud');
            }
        }

        // Hỏi người dùng khi máy này và Cloud đều có dữ liệu riêng, chưa từng đồng bộ với nhau.
        function askFirstSync() {
            const msg = `Cloud ĐÃ CÓ dữ liệu, máy này cũng có dữ liệu riêng.\n\n- OK: lấy dữ liệu từ Cloud về máy này (dữ liệu máy này sẽ bị thay thế, nhưng được tự sao lưu trước).\n- Cancel: đưa dữ liệu máy này lên Cloud (dữ liệu trên Cloud sẽ bị thay thế).`;
            return confirm(msg) ? 'down' : 'up';
        }

        // force: true = coi Cloud là chuẩn, ghi đè máy này.
        async function syncDownAll(force) {
            if (!supabaseClient) return;
            try {
                const clouds = {};
                for (const key of SYNC_KEYS) clouds[key] = await fetchCloud(key);
                const firstSync = SYNC_KEYS.some(k => !localStorage.getItem('lb_sync_time_' + k));
                const cloudHasData = SYNC_KEYS.some(k => clouds[k].arr.length > 0);
                const localHasData = SYNC_KEYS.some(k => load(k).length > 0);
                const seedOnly = localStorage.getItem('lb_seed_only') === '1';

                let mode = 'merge';
                if (force) mode = 'down';
                else if (firstSync && cloudHasData) {
                    mode = (!localHasData || seedOnly) ? 'down' : askFirstSync();
                }

                if (mode !== 'merge' && localHasData && !seedOnly) {
                    await takeSnapshot('safety', 'Trước khi đồng bộ Cloud');
                }

                let changed = false;
                for (const key of SYNC_KEYS) {
                    const c = clouds[key];
                    if (mode === 'up') {
                        await writeCloud(key, load(key), loadTomb(key));
                    } else if (mode === 'down' && c.exists) {
                        applyLocal(key, c.arr, c.tomb);
                        localStorage.setItem('lb_sync_time_' + key, c.updated || new Date().toISOString());
                        changed = true;
                    } else {
                        await reconcileKey(key, false);
                    }
                }
                if (changed || mode === 'merge') refreshActivePage();
            } catch (e) {
                console.error('Lỗi đồng bộ Cloud:', e);
                updateCloudStatus('error', 'Lỗi đồng bộ');
            }
        }

        function subscribeToChanges() {
            if (!supabaseClient) return;
            if (realtimeChannel) realtimeChannel.unsubscribe();

            realtimeChannel = supabaseClient
                .channel('public:spa_data')
                .on('postgres_changes', { event: '*', schema: 'public', table: 'spa_data' }, payload => {
                    if (!payload.new) return;
                    if (_ownWrites.has(payload.new.updated_at)) return; // echo từ chính máy này
                    const base = String(payload.new.key).replace(/__tomb$/, '');
                    if (SYNC_KEYS.indexOf(base) === -1) return;
                    queueReconcile(base, true);
                })
                .subscribe();
        }

        window.addEventListener('online', () => {
            if (cloudConfig().enabled) initSupabase();
        });


        function translateKey(key) {
            const m = { customers: 'Khách hàng', services: 'Dịch vụ', history: 'Lịch sử', sessionLogs: 'Buổi làm việc', appointments: 'Lịch hẹn' };
            return m[key] || key;
        }

        function updateCloudStatus(status, message = '') {
            const el = document.getElementById('cloudStatus');
            if (!el) return;
            el.style.display = 'flex';
            if (status === 'disabled') {
                el.style.color = '#64748b';
                el.style.background = '#f1f5f9';
                el.querySelector('span').textContent = 'Chưa bật Cloud';
                el.querySelector('i').className = 'fas fa-cloud-slash';
            } else if (status === 'connecting') {
                el.style.color = '#d97706';
                el.style.background = '#fffbeb';
                el.querySelector('span').textContent = 'Đang kết nối...';
                el.querySelector('i').className = 'fas fa-sync fa-spin';
            } else if (status === 'connected') {
                el.style.color = '#059669';
                el.style.background = '#ecfdf5';
                el.querySelector('span').textContent = 'Đã đồng bộ Cloud';
                el.querySelector('i').className = 'fas fa-cloud';
            } else if (status === 'error') {
                el.style.color = '#dc2626';
                el.style.background = '#fef2f2';
                el.querySelector('span').textContent = message || 'Lỗi Cloud';
                el.querySelector('i').className = 'fas fa-exclamation-triangle';
            }
        }

        function toggleCloudInputs() {
            const enabled = document.getElementById('cloudEnabled').value === 'true';
            document.getElementById('cloudInputs').style.display = enabled ? 'block' : 'none';
        }

        function openCloudModal() {
            const enabled = localStorage.getItem('lb_cloud_enabled') === 'true';
            document.getElementById('cloudEnabled').value = enabled ? 'true' : 'false';
            document.getElementById('supabaseUrl').value = localStorage.getItem('lb_supabase_url') || '';
            document.getElementById('supabaseKey').value = localStorage.getItem('lb_supabase_key') || '';
            toggleCloudInputs();
            openM('cloudModal');
        }

        async function saveCloudConfig() {
            const enabled = document.getElementById('cloudEnabled').value === 'true';
            const url = document.getElementById('supabaseUrl').value.trim();
            const key = document.getElementById('supabaseKey').value.trim();

            if (enabled && (!url || !key)) {
                toast('Vui lòng nhập đầy đủ URL và Anon Key!', 'error');
                return;
            }

            // Đổi sang dự án Supabase khác: coi như chưa đồng bộ lần nào
            if (url !== localStorage.getItem('lb_supabase_url')) {
                SYNC_KEYS.forEach(k => localStorage.removeItem('lb_sync_time_' + k));
            }
            localStorage.setItem('lb_cloud_enabled', enabled ? 'true' : 'false');
            localStorage.setItem('lb_supabase_url', url);
            localStorage.setItem('lb_supabase_key', key);
            closeM('cloudModal');

            if (enabled) {
                showLoading();
                try {
                    if (typeof supabase === 'undefined') {
                        throw new Error('Thư viện Supabase chưa được tải. Vui lòng kiểm tra kết nối mạng!');
                    }
                    supabaseClient = supabase.createClient(url, key);
                    const { error } = await supabaseClient.from('spa_data').select('key').limit(1);
                    if (error) throw error;
                    await syncDownAll();
                    hideLoading();
                    updateCloudStatus('connected');
                    subscribeToChanges();
                    toast('Đã kết nối và đồng bộ Cloud!');
                } catch (e) {
                    hideLoading();
                    console.error(e);
                    toast('Kết nối thất bại: ' + (e.message || 'Sai URL/Key hoặc chưa chạy SQL tạo bảng!'), 'error');
                    updateCloudStatus('error', 'Lỗi kết nối');
                }
            } else {
                supabaseClient = null;
                if (realtimeChannel) {
                    realtimeChannel.unsubscribe();
                    realtimeChannel = null;
                }
                updateCloudStatus('disabled');
                toast('Đã tắt đồng bộ Cloud.');
            }
        }

        function genId(arr) {
            return SyncMerge.nextId(arr, Date.now());
        }
        function fmt(n) { if (n === null || n === undefined) return '0₫'; return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(n); }
        function dmy(s) { if (!s) return '--/--/----'; try { return new Date(s).toLocaleDateString('vi-VN', { day: 2, month: 2, year: 'numeric' }); } catch (e) { return s; } }
        function today() { return new Date().toISOString().split('T')[0]; }
        function formatVnMonth(monthStr) {
            if (!monthStr) return 'Tất cả';
            const parts = monthStr.split('-');
            if (parts.length < 2) return monthStr;
            return `Tháng ${parts[1]}/${parts[0]}`;
        }
        function parseMonthFromDateStr(dateStr) {
            if (!dateStr) return null;
            if (/^\d{4}-\d{2}/.test(dateStr)) {
                return dateStr.substring(0, 7);
            }
            if (dateStr.includes('/')) {
                const parts = dateStr.split('/');
                if (parts.length === 3) {
                    const y = parts[2].trim();
                    const m = parts[1].trim().padStart(2, '0');
                    return `${y}-${m}`;
                }
            }
            try {
                const d = new Date(dateStr);
                if (!isNaN(d.getTime())) {
                    return d.toISOString().substring(0, 7);
                }
            } catch (e) {}
            return null;
        }
        function getAvailableMonths() {
            const months = new Set();

            // Add current month and past few months to make sure they are always select-able
            const now = new Date();
            for (let i = 0; i < 12; i++) {
                const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                months.add(d.toISOString().substring(0, 7));
            }

            // Add months from session logs
            const logs = load('sessionLogs');
            logs.forEach(l => {
                if (l.date && l.date.length >= 7) {
                    months.add(l.date.substring(0, 7));
                }
            });

            // Add months from services
            const services = load('services');
            services.forEach(s => {
                if (s.startDate && s.startDate.length >= 7) {
                    months.add(s.startDate.substring(0, 7));
                }
            });

            // Convert to array and sort descending
            return Array.from(months).sort().reverse();
        }
        function now() { return new Date().toISOString(); }
        function toast(msg, type) { const a = document.getElementById('toastArea'); const t = document.createElement('div'); t.className = 'toast' + (type === 'error' ? ' err' : ''); t.innerHTML = '<i class="fas ' + (type === 'error' ? 'fa-times-circle' : 'fa-check-circle') + '" style="color:' + (type === 'error' ? '#dc2626' : '#059669') + ';margin-right:8px"></i>' + msg; a.appendChild(t); setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300) }, 3000); }
        function openM(id) { document.getElementById(id).classList.add('active'); }
        function closeM(id) { document.getElementById(id).classList.remove('active'); }
        function toggleSidebar() { document.getElementById('sidebar').classList.toggle('open'); }

        // === DEDUPLICATION: Xóa dữ liệu trùng lặp ===
        function dedupData() {
            let changed = false;
            // Dedup services
            let sv = load('services');
            const svBefore = sv.length;
            const svSeen = new Set();
            sv = sv.filter(s => {
                // Create fingerprint from key fields (excluding id)
                const fp = `${s.customerId}|${s.name}|${s.totalSessions}|${s.price}|${s.startDate || ''}|${s.staff || ''}`;
                if (svSeen.has(fp)) return false;
                svSeen.add(fp);
                return true;
            });
            if (sv.length < svBefore) {
                // Re-assign IDs to avoid gaps
                sv.forEach((s, i) => s.id = i + 1);
                save('services', sv);
                changed = true;
                console.log(`Dedup: Removed ${svBefore - sv.length} duplicate services`);
            }

            // Dedup session logs
            let logs = load('sessionLogs');
            const logsBefore = logs.length;
            const logSeen = new Set();
            logs = logs.filter(l => {
                const fp = `${l.serviceId}|${l.customerId}|${l.date}|${l.staff || ''}|${l.note || ''}`;
                if (logSeen.has(fp)) return false;
                logSeen.add(fp);
                return true;
            });
            if (logs.length < logsBefore) {
                logs.forEach((l, i) => l.id = i + 1);
                save('sessionLogs', logs);
                changed = true;
                console.log(`Dedup: Removed ${logsBefore - logs.length} duplicate session logs`);
            }

            // Dedup customers
            let cus = load('customers');
            const cusBefore = cus.length;
            const cusSeen = new Set();
            cus = cus.filter(c => {
                const fp = `${(c.name || '').toLowerCase()}|${c.phone || ''}`;
                if (cusSeen.has(fp)) return false;
                cusSeen.add(fp);
                return true;
            });
            if (cus.length < cusBefore) {
                cus.forEach((c, i) => c.id = i + 1);
                save('customers', cus);
                changed = true;
                console.log(`Dedup: Removed ${cusBefore - cus.length} duplicate customers`);
            }

            // Dedup appointments
            let apt = load('appointments');
            const aptBefore = apt.length;
            const aptSeen = new Set();
            apt = apt.filter(a => {
                const fp = `${a.customerId}|${a.date}|${a.time}|${a.service || ''}`;
                if (aptSeen.has(fp)) return false;
                aptSeen.add(fp);
                return true;
            });
            if (apt.length < aptBefore) {
                apt.forEach((a, i) => a.id = i + 1);
                save('appointments', apt);
                changed = true;
                console.log(`Dedup: Removed ${aptBefore - apt.length} duplicate appointments`);
            }

            if (changed) {
                toast(`Đã dọn dẹp dữ liệu trùng lặp!`);
            }
            return changed;
        }

        // === SESSION LOG FUNCTIONS ===
        function getSessionLogs(serviceId) {
            let logs = load('sessionLogs');
            if (serviceId) {
                logs = logs.filter(l => l.serviceId === serviceId);
            }
            return logs.sort((a, b) => b.date > a.date ? 1 : -1);
        }

        function getSessionLogsByCustomer(customerId) {
            let logs = load('sessionLogs');
            return logs.filter(l => l.customerId === customerId).sort((a, b) => b.date > a.date ? 1 : -1);
        }

        // === SEARCHABLE CUSTOMER DROPDOWN ===
        function initSearchSelect(hiddenId, selectedId) {
            const customers = load('customers');
            const searchInput = document.getElementById(hiddenId + 'Search');
            const hiddenInput = document.getElementById(hiddenId);
            const dropdown = document.getElementById(hiddenId + 'Dropdown');
            if (!searchInput || !hiddenInput || !dropdown) return;

            // Reset
            hiddenInput.value = '';
            searchInput.value = '';
            searchInput.classList.remove('has-value');

            // Pre-select if editing
            if (selectedId) {
                const selected = customers.find(x => x.id === selectedId);
                if (selected) {
                    hiddenInput.value = selected.id;
                    searchInput.value = selected.name;
                    searchInput.classList.add('has-value');
                }
            }

            // Render dropdown items
            function renderDropdown(query) {
                const q = (query || '').toLowerCase().trim();
                const filtered = q
                    ? customers.filter(c => c.name.toLowerCase().includes(q) || (c.phone || '').includes(q))
                    : customers;

                if (filtered.length === 0) {
                    dropdown.innerHTML = '<div class="ss-empty"><i class="fas fa-search" style="margin-right:6px"></i>Không tìm thấy KH nào</div>';
                } else {
                    dropdown.innerHTML = filtered.map(c => `
                        <div class="ss-item" data-id="${c.id}" data-name="${c.name}">
                            <div class="ss-av">${c.name[0]}</div>
                            <div class="ss-info">
                                <div class="ss-name">${c.name}</div>
                                <div class="ss-phone">${c.phone || ''}</div>
                            </div>
                        </div>
                    `).join('');
                }
            }

            // Remove old event listeners by cloning
            const newSearch = searchInput.cloneNode(true);
            searchInput.parentNode.replaceChild(newSearch, searchInput);

            // Focus → show dropdown
            newSearch.addEventListener('focus', () => {
                renderDropdown(newSearch.value);
                dropdown.classList.add('open');
            });

            // Typing → filter
            newSearch.addEventListener('input', () => {
                hiddenInput.value = '';
                newSearch.classList.remove('has-value');
                renderDropdown(newSearch.value);
                dropdown.classList.add('open');
            });

            // Click outside → close dropdown
            document.addEventListener('click', function closeDropdown(e) {
                const wrap = document.getElementById(hiddenId + 'Wrap');
                if (wrap && !wrap.contains(e.target)) {
                    dropdown.classList.remove('open');
                }
            });

            // Delegate click on items
            dropdown.addEventListener('click', (e) => {
                const item = e.target.closest('.ss-item');
                if (item) {
                    hiddenInput.value = item.dataset.id;
                    newSearch.value = item.dataset.name;
                    newSearch.classList.add('has-value');
                    dropdown.classList.remove('open');
                }
            });

            // Initial render
            renderDropdown('');
        }

        function clearSearchSelect(hiddenId) {
            const searchInput = document.getElementById(hiddenId + 'Search');
            const hiddenInput = document.getElementById(hiddenId);
            if (searchInput) {
                searchInput.value = '';
                searchInput.classList.remove('has-value');
                searchInput.focus();
            }
            if (hiddenInput) hiddenInput.value = '';
        }

        function addSession(serviceId, staff, date, note) {
            const svList = load('services');
            const idx = svList.findIndex(x => x.id === serviceId);
            if (idx < 0) { toast('Không tìm thấy dịch vụ!', 'error'); return false; }
            const sv = svList[idx];
            if (sv.doneSessions >= sv.totalSessions) { toast('Dịch vụ đã hoàn thành đủ buổi!', 'error'); return false; }

            const c = load('customers').find(x => x.id === sv.customerId);
            const logs = load('sessionLogs');
            
            // Increment doneSessions
            sv.doneSessions = (sv.doneSessions || 0) + 1;
            // Auto complete if done
            if (sv.doneSessions >= sv.totalSessions) {
                sv.status = 'Hoàn thành';
            }
            save('services', svList);

            const log = {
                id: genId(logs),
                serviceId: serviceId,
                customerId: sv.customerId,
                customerName: c ? c.name : 'N/A',
                serviceName: sv.name,
                date: date || today(),
                staff: staff || sv.staff || 'Chưa có',
                note: note || '',
                createdAt: now()
            };
            logs.push(log);
            save('sessionLogs', logs);

            // Add history entry
            const h = load('history');
            h.push({
                id: genId(h),
                timestamp: now(),
                type: 'session',
                customerId: sv.customerId,
                customerName: c ? c.name : 'N/A',
                action: `Hoàn thành buổi ${sv.doneSessions}/${sv.totalSessions}: ${sv.name}`,
                details: `NV: ${staff || sv.staff || 'Chưa có'} - Ngày: ${date || today()}`,
                updatedBy: staff || 'Admin'
            });
            save('history', h);

            toast(`Đã ghi nhận buổi ${sv.doneSessions}/${sv.totalSessions} - ${sv.name}`);
            return true;
        }

        function deleteSession(logId) {
            const logs = load('sessionLogs');
            const log = logs.find(x => x.id === logId);
            if (!log) { toast('Không tìm thấy!', 'error'); return; }

            // Decrement doneSessions
            const svList = load('services');
            const svIdx = svList.findIndex(x => x.id === log.serviceId);
            if (svIdx >= 0) {
                svList[svIdx].doneSessions = Math.max(0, (svList[svIdx].doneSessions || 0) - 1);
                if (svList[svIdx].status === 'Hoàn thành' && svList[svIdx].doneSessions < svList[svIdx].totalSessions) {
                    svList[svIdx].status = 'Đang làm';
                }
                save('services', svList);
            }

            save('sessionLogs', logs.filter(l => l.id !== logId));
            toast('Đã xóa buổi ghi nhận');

            // Refresh current view
            const activePage = document.querySelector('.nav-item.active');
            if (activePage) go(activePage.dataset.page);
        }

        // === SHOW SESSION HISTORY MODAL ===
        function showSessionHistory(serviceId) {
            const logs = getSessionLogs(serviceId);
            const sv = load('services').find(x => x.id === serviceId);
            if (!sv) { toast('Không tìm thấy dịch vụ!', 'error'); return; }

            const html = `
                <div style="margin-bottom:12px">
                    <strong>${sv.name}</strong> - ${sv.doneSessions}/${sv.totalSessions} buổi
                    <span style="color:#94a3b8;font-size:0.85rem;margin-left:8px">(${sv.staff || 'Chưa có NV'})</span>
                </div>
                ${logs.length === 0
                    ? '<div style="text-align:center;padding:20px;color:#94a3b8">Chưa có buổi nào được ghi nhận</div>'
                    : logs.map((l, idx) => `
                        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid #f1f5f9">
                            <div>
                                <div><strong>Buổi #${logs.length - idx}</strong></div>
                                <div style="font-size:0.82rem;color:#94a3b8">
                                    <i class="fas fa-calendar"></i> ${dmy(l.date)} 
                                    <i class="fas fa-user" style="margin-left:8px"></i> ${l.staff}
                                    ${l.note ? `<br><i class="fas fa-comment" style="margin-left:0"></i> ${l.note}` : ''}
                                </div>
                            </div>
                            <button class="btn" style="padding:4px 8px;background:#fef2f2;color:#dc2626;font-size:0.8rem" onclick="deleteSession(${l.id});showSessionHistory(${serviceId})">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    `).join('')
                }
            `;
            showModal(`Lịch sử buổi - ${sv.name}`, html);

            // Customize the close behavior to reopen viewCus(customerId) if opened from Customer page
            const m = document.getElementById('dynamicModal');
            if (m) {
                const activeTab = document.querySelector('.nav-item.active');
                const fromCusPage = activeTab && activeTab.dataset.page === 'customers';
                const restoreCusView = () => {
                    m.remove();
                    if (fromCusPage) {
                        viewCus(sv.customerId);
                    }
                };
                const closeBtn = m.querySelector('.modal-close');
                const bg = m.querySelector('.modal-bg');
                if (closeBtn) closeBtn.onclick = restoreCusView;
                if (bg) bg.onclick = restoreCusView;
            }
        }

        // === INIT DATA ===
        if (!localStorage.getItem('lb_inited')) {
            _inSeed = true;
            const customers = [
                { id: 1, name: 'Nguyễn Thị Hương', phone: '0912345678', dob: '1995-06-15', gender: 'Nữ', address: '123 Nguyễn Huệ, Q1, TP.HCM', note: 'VIP', createdAt: '2025-12-01' },
                { id: 2, name: 'Trần Thị Mai', phone: '0909876543', dob: '1990-03-22', gender: 'Nữ', address: '456 Lê Lợi, Q3, TP.HCM', note: 'Dị ứng bạc hà', createdAt: '2026-01-15' },
                { id: 3, name: 'Lê Văn An', phone: '0933557799', dob: '1988-11-08', gender: 'Nam', address: '789 Võ Văn Tần, Q10, TP.HCM', note: '', createdAt: '2026-02-20' },
                { id: 4, name: 'Phạm Thị Thanh', phone: '0977886655', dob: '2000-09-30', gender: 'Nữ', address: '321 Hoàng Diệu, Q4, TP.HCM', note: 'Có bầu', createdAt: '2026-03-10' },
                { id: 5, name: 'Hoàng Thu Trang', phone: '0812345678', dob: '1993-12-05', gender: 'Nữ', address: '654 Hai Bà Trưng, Q1, TP.HCM', note: '', createdAt: '2026-04-01' }
            ];
            const services = [
                { id: 1, customerId: 1, name: 'Massage Body trị liệu', totalSessions: 10, doneSessions: 7, price: 5000000, paid: 3500000, startDate: '2026-01-10', staff: 'Minh Anh', status: 'Đang làm', note: '' },
                { id: 2, customerId: 1, name: 'Trị nám da collagen', totalSessions: 6, doneSessions: 6, price: 12000000, paid: 12000000, startDate: '2025-12-15', staff: 'Ngọc Hà', status: 'Hoàn thành', note: '' },
                { id: 3, customerId: 2, name: 'Massage mặt nâng cơ', totalSessions: 8, doneSessions: 5, price: 6400000, paid: 4000000, startDate: '2026-02-01', staff: 'Minh Anh', status: 'Đang làm', note: '' },
                { id: 4, customerId: 2, name: 'Tắm trắng toàn thân', totalSessions: 5, doneSessions: 2, price: 7500000, paid: 3000000, startDate: '2026-03-20', staff: 'Thu Hà', status: 'Đang làm', note: '' },
                { id: 5, customerId: 3, name: 'Massage Body đá nóng', totalSessions: 6, doneSessions: 4, price: 3600000, paid: 2400000, startDate: '2026-03-05', staff: 'Minh Anh', status: 'Đang làm', note: '' },
                { id: 6, customerId: 4, name: 'Massage bầu nhẹ nhàng', totalSessions: 4, doneSessions: 1, price: 2000000, paid: 500000, startDate: '2026-04-01', staff: 'Thu Hà', status: 'Đang làm', note: '' },
                { id: 7, customerId: 5, name: 'Cắt mí Hàn Quốc', totalSessions: 1, doneSessions: 0, price: 15000000, paid: 5000000, startDate: '2026-05-01', staff: 'BS Tuấn', status: 'Đang làm', note: '' },
                { id: 8, customerId: 5, name: 'Trị mụn chuyên sâu', totalSessions: 8, doneSessions: 3, price: 4800000, paid: 1800000, startDate: '2026-04-10', staff: 'Ngọc Hà', status: 'Tạm dừng', note: '' }
            ];
            const history = [
                { id: 1, timestamp: '2025-12-01T00:00:00Z', type: 'add', customerId: 1, customerName: 'Nguyễn Thị Hương', action: 'Thêm KH mẫu', details: '0912345678', updatedBy: 'Hệ thống' },
                { id: 2, timestamp: '2026-01-15T00:00:00Z', type: 'add', customerId: 2, customerName: 'Trần Thị Mai', action: 'Thêm KH mẫu', details: '0909876543', updatedBy: 'Hệ thống' },
                { id: 3, timestamp: '2026-01-10T00:00:00Z', type: 'add', customerId: 1, customerName: 'Nguyễn Thị Hương', action: 'Thêm DV: Massage Body', details: '10 buổi - 5.000.000₫', updatedBy: 'Hệ thống' }
            ];
            // Sample session logs for existing data
            const sessionLogs = [];
            // Generate session logs for services that have doneSessions > 0
            services.forEach(sv => {
                const c = customers.find(x => x.id === sv.customerId);
                for (let i = 0; i < sv.doneSessions; i++) {
                    const d = new Date(sv.startDate);
                    d.setDate(d.getDate() + i * 7); // Add 7 days per session
                    sessionLogs.push({
                        id: sessionLogs.length + 1,
                        serviceId: sv.id,
                        customerId: sv.customerId,
                        customerName: c ? c.name : 'N/A',
                        serviceName: sv.name,
                        date: d.toISOString().split('T')[0],
                        staff: sv.staff || 'Nhân viên',
                        note: '',
                        createdAt: d.toISOString()
                    });
                }
            });
            const appointments = [
                { id: 1, customerId: 1, customerName: 'Nguyễn Thị Hương', date: '2026-05-18', time: '09:00', service: 'Massage Body', note: 'Buổi 8', status: 'scheduled' },
                { id: 2, customerId: 2, customerName: 'Trần Thị Mai', date: '2026-05-18', time: '14:30', service: 'Tắm trắng', note: '', status: 'scheduled' },
                { id: 3, customerId: 3, customerName: 'Lê Văn An', date: '2026-05-19', time: '10:00', service: 'Massage đá nóng', note: 'Buổi 5', status: 'scheduled' },
                { id: 4, customerId: 5, customerName: 'Hoàng Thu Trang', date: '2026-05-20', time: '15:00', service: 'Cắt mí', note: '', status: 'scheduled' }
            ];
            save('customers', customers);
            save('services', services);
            save('history', history);
            save('sessionLogs', sessionLogs);
            save('appointments', appointments);
            _inSeed = false;
            localStorage.setItem('lb_seed_only', '1'); // chỉ có dữ liệu mẫu, chưa có dữ liệu thật
            localStorage.setItem('lb_inited', '1');
        }

        // === EMPLOYEE COLOR MAP ===
        const employeeColors = {
            'Minh Anh': '#2563eb',
            'Ngọc Hà': '#059669',
            'Thu Hà': '#d97706',
            'BS Tuấn': '#7c3aed'
        };
        function getEmployeeColor(name) {
            if (employeeColors[name]) return employeeColors[name];
            // Generate consistent color from name
            let hash = 0;
            for (let i = 0; i < name.length; i++) {
                hash = name.charCodeAt(i) + ((hash << 5) - hash);
            }
            const hue = Math.abs(hash) % 360;
            return `hsl(${hue}, 65%, 50%)`;
        }

        // === APP LOGIC ===
        const pageTitles = {
            dashboard: ['Tổng quan', 'Labonita Beauty'],
            customers: ['Khách hàng', 'Quản lý KH'],
            services: ['Dịch vụ', 'Quản lý DV'],
            employees: ['Nhân viên', 'Báo cáo theo nhân viên'],
            history: ['Lịch sử', 'Thay đổi'],
            appointments: ['Lịch hẹn', 'Quản lý hẹn'],
            debt: ['Công nợ', 'Danh sách khách còn nợ tiền']
        };

        function go(page) {
            document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === page));
            const t = pageTitles[page] || pageTitles.dashboard;
            document.getElementById('pgTitle').textContent = t[0];
            document.getElementById('pgSub').textContent = t[1];
            document.title = 'Labonita Beauty - ' + t[0];

            // Đóng sidebar trên mobile
            if (window.innerWidth <= 768) {
                document.getElementById('sidebar').classList.remove('open');
            }

            if (page === 'dashboard') renderDashboard();
            else if (page === 'customers') renderCusFull();
            else if (page === 'services') renderServices();
            else if (page === 'employees') renderEmployees();
            else if (page === 'history') renderHistory();
            else if (page === 'appointments') renderAppointments();
            else if (page === 'debt') renderDebt();
        }

        // === EMPLOYEE REPORT PAGE ===
        function getEmployeeReport(selectedMonth) {
            const logs = load('sessionLogs');
            const sv = load('services');
            const svMap = {};
            sv.forEach(s => svMap[s.id] = s);

            // Filter logs by selected month (if provided)
            const filteredLogs = logs.filter(l => {
                if (!selectedMonth) return true;
                return (l.date || '').startsWith(selectedMonth);
            });

            // staff -> serviceName -> count
            const report = {};
            filteredLogs.forEach(l => {
                if (!report[l.staff]) report[l.staff] = {};
                if (!report[l.staff][l.serviceName]) report[l.staff][l.serviceName] = 0;
                report[l.staff][l.serviceName]++;
            });

            return report;
        }

        function renderEmployees() {
            // Ensure the page skeleton exists
            const pageEmployees = document.getElementById('page-employees');
            if (!pageEmployees) {
                const currentMonth = new Date().toISOString().substring(0, 7);
                const availableMonths = getAvailableMonths();
                document.getElementById('pageContent').innerHTML = `
    <div class="page active" id="page-employees">
        <div class="card" style="margin-bottom: 16px;">
            <div class="card-body">
                <div class="filter-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px;">
                    <div class="form-group">
                        <label><i class="fas fa-calendar-alt"></i> Lọc theo tháng</label>
                        <select class="form-control" id="fEmpMonth" onchange="renderEmployees()">
                            <option value="">Tất cả thời gian</option>
                            ${availableMonths.map(m => `<option value="${m}" ${m === currentMonth ? 'selected' : ''}>${formatVnMonth(m)}</option>`).join('')}
                        </select>
                    </div>
                </div>
            </div>
        </div>
        <div id="empStatsContainer"></div>
        <div id="empReportContainer"></div>
    </div>`;
            }

            const selectedMonth = document.getElementById('fEmpMonth').value;
            const report = getEmployeeReport(selectedMonth);
            const staffNames = Object.keys(report).sort();
            const c = load('customers');
            document.getElementById('cCount').textContent = c.length;

            const allLogs = load('sessionLogs');
            const filteredLogs = allLogs.filter(l => !selectedMonth || (l.date || '').startsWith(selectedMonth));

            // Render stats
            const statsContainer = document.getElementById('empStatsContainer');
            if (statsContainer) {
                const services = load('services');
                const filteredServices = services.filter(s => !selectedMonth || (s.startDate || '').startsWith(selectedMonth));
                const monthlyRevenue = filteredServices.reduce((sum, s) => sum + (s.paid || 0), 0);

                statsContainer.innerHTML = `
        <div class="stats">
            <div class="stat"><div class="stat-icon" style="background:#eff6ff;color:#2563eb"><i class="fas fa-user-tie"></i></div><div><div class="stat-num">${staffNames.length}</div><div class="stat-label">Nhân viên</div></div></div>
            <div class="stat"><div class="stat-icon" style="background:#ecfdf5;color:#059669"><i class="fas fa-check-circle"></i></div><div><div class="stat-num">${filteredLogs.length}</div><div class="stat-label">${selectedMonth ? `Đã làm trong ${formatVnMonth(selectedMonth)}` : 'Tổng buổi đã làm'}</div></div></div>
            <div class="stat"><div class="stat-icon" style="background:#fffbeb;color:#d97706"><i class="fas fa-concierge-bell"></i></div><div><div class="stat-num">${load('services').filter(s => s.status === 'Đang làm').length}</div><div class="stat-label">DV đang thực hiện</div></div></div>
            <div class="stat"><div class="stat-icon" style="background:#fef2f2;color:#dc2626"><i class="fas fa-coins"></i></div><div><div class="stat-num">${fmt(monthlyRevenue)}</div><div class="stat-label">${selectedMonth ? `Doanh thu ${formatVnMonth(selectedMonth)}` : 'Tổng doanh thu'}</div></div></div>
        </div>`;
            }

            // Render report list
            const reportContainer = document.getElementById('empReportContainer');
            if (reportContainer) {
                reportContainer.innerHTML = staffNames.length === 0 ?
                    `<div class="card"><div class="card-body"><div style="text-align:center;padding:40px;color:#94a3b8"><i class="fas fa-user-tie" style="font-size:2rem;display:block;margin-bottom:8px"></i>Chưa có dữ liệu nhân viên ${selectedMonth ? 'trong tháng này' : ''}</div></div></div>` :
                    staffNames.map(name => {
                        const services = report[name];
                        const totalBuoi = Object.values(services).reduce((a, b) => a + b, 0);
                        const serviceList = Object.keys(services);
                        const otherServices = serviceList.length > 3 ? serviceList.slice(3) : [];
                        const topServices = serviceList.slice(0, 3);
                        return `
        <div class="card">
            <div class="card-header">
                <h3>
                    <span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${getEmployeeColor(name)};margin-right:8px"></span>
                    ${name}
                    <span class="badge" style="margin-left:8px">${totalBuoi} buổi</span>
                </h3>
                <button class="btn btn-outline" style="padding:4px 12px;font-size:0.8rem" onclick="showEmployeeDetail('${name}')">
                    <i class="fas fa-eye"></i> Chi tiết
                </button>
            </div>
            <div class="card-body">
                <table>
                    <thead><tr><th>Dịch vụ</th><th>Số buổi</th></tr></thead>
                    <tbody>
                        ${topServices.map(svc => `
                            <tr><td>${svc}</td><td><strong>${services[svc]}</strong></td></tr>
                        `).join('')}
                        ${otherServices.length > 0 ? `<tr><td colspan="2" style="text-align:center;color:#94a3b8;font-size:0.82rem">...và ${otherServices.length} dịch vụ khác (<a href="#" onclick="showEmployeeDetail('${name}');return false">xem chi tiết</a>)</td></tr>` : ''}
                    </tbody>
                </table>
            </div>
        </div>`;
                    }).join('');
            }
        }

        function showEmployeeDetail(staffName, showAll = false, selectedMonth = undefined) {
            if (selectedMonth === undefined) {
                const detailEl = document.getElementById('detailEmpMonth');
                if (detailEl) {
                    selectedMonth = detailEl.value;
                } else {
                    const mainEl = document.getElementById('fEmpMonth');
                    selectedMonth = mainEl ? mainEl.value : new Date().toISOString().substring(0, 7);
                }
            }

            const allLogs = load('sessionLogs').filter(l => l.staff === staffName);
            const logs = allLogs.filter(l => !selectedMonth || (l.date || '').startsWith(selectedMonth)).sort((a, b) => b.date > a.date ? 1 : -1);

            const services = {};
            logs.forEach(l => {
                if (!services[l.serviceName]) services[l.serviceName] = 0;
                services[l.serviceName]++;
            });
            const totalBuoi = logs.length;
            const customers = {};
            logs.forEach(l => {
                if (!customers[l.customerName]) customers[l.customerName] = 0;
                customers[l.customerName]++;
            });

            const displayedLogs = showAll ? logs : logs.slice(0, 20);

            const html = `
                <div style="margin-bottom:16px">
                    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-wrap:wrap;gap:8px">
                        <div style="display:flex;align-items:center;gap:8px">
                            <span style="display:inline-block;width:16px;height:16px;border-radius:50%;background:${getEmployeeColor(staffName)}"></span>
                            <span style="font-size:1.2rem;font-weight:700">${staffName}</span>
                            <span style="font-size:0.88rem;color:#64748b">(${formatVnMonth(selectedMonth)})</span>
                            <span class="badge">${totalBuoi} buổi</span>
                        </div>
                        <div style="display:flex;align-items:center;gap:4px;font-size:0.85rem">
                            <label><i class="fas fa-calendar-alt"></i> Tháng: </label>
                            <select id="detailEmpMonth" class="form-control" style="padding:2px 8px;font-size:0.82rem;width:auto;height:auto" onchange="showEmployeeDetail('${staffName}', ${showAll}, this.value)">
                                <option value="">Tất cả thời gian</option>
                                ${getAvailableMonths().map(m => `<option value="${m}" ${m === selectedMonth ? 'selected' : ''}>${formatVnMonth(m)}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                    <div class="card" style="margin-bottom:12px">
                        <div class="card-header"><h3><i class="fas fa-concierge-bell"></i> Dịch vụ đã thực hiện</h3></div>
                        <div class="card-body">
                            <table style="width:100%">
                                <thead><tr><th>Dịch vụ</th><th>Số buổi</th></tr></thead>
                                <tbody>
                                    ${Object.keys(services).sort((a, b) => services[b] - services[a]).map(svc => `
                                        <tr><td>${svc}</td><td><strong>${services[svc]}</strong></td></tr>
                                    `).join('')}
                                    <tr style="background:#f8fafc;font-weight:700">
                                        <td>Tổng cộng</td><td>${totalBuoi} buổi</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                    <div class="card" style="margin-bottom:12px">
                        <div class="card-header"><h3><i class="fas fa-users"></i> Khách hàng đã phục vụ</h3></div>
                        <div class="card-body">
                            <table style="width:100%">
                                <thead><tr><th>Khách hàng</th><th>Số buổi</th></tr></thead>
                                <tbody>
                                    ${Object.keys(customers).sort((a, b) => customers[b] - customers[a]).map(cus => `
                                        <tr><td>${cus}</td><td><strong>${customers[cus]}</strong> buổi</td></tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                    </div>
                    ${logs.length > 0 ? `
                    <div class="card">
                        <div class="card-header"><h3><i class="fas fa-history"></i> Lịch sử các buổi ${showAll ? 'đã làm' : 'gần đây'}</h3></div>
                        <div class="card-body">
                            ${displayedLogs.map(l => `
                                <div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #f1f5f9;font-size:0.85rem">
                                    <span>${l.serviceName}</span>
                                    <span style="color:#94a3b8">${l.customerName} - ${dmy(l.date)}</span>
                                </div>
                            `).join('')}
                            ${showAll
                        ? (totalBuoi > 20 ? `<div style="text-align:center;padding:8px;font-size:0.82rem"><a href="#" style="color:#2563eb;text-decoration:none" onclick="showEmployeeDetail('${staffName}', false);return false">Thu gọn (Hiển thị 20 buổi)</a></div>` : '')
                        : (totalBuoi > 20 ? `<div style="text-align:center;padding:8px;color:#94a3b8;font-size:0.82rem">...hiển thị 20 buổi gần nhất. <a href="#" style="color:#2563eb;text-decoration:none;font-weight:600" onclick="showEmployeeDetail('${staffName}', true);return false">Xem tất cả (${totalBuoi} buổi)</a></div>` : '')
                    }
                        </div>
                    </div>` : ''}
                </div>
            `;
            showModal(`Báo cáo nhân viên: ${staffName}`, html);
        }

        // === DASHBOARD EMPLOYEE STATS ===
        function renderEmployeeStats() {
            const report = getEmployeeReport();
            const staffNames = Object.keys(report).sort();
            if (staffNames.length === 0) return '';

            const totalBuoi = load('sessionLogs').length;

            return `
        <div class="card">
            <div class="card-header">
                <h3><i class="fas fa-user-tie"></i> Nhân viên</h3>
                <a href="#" onclick="go('employees');return false" style="font-size:0.82rem;color:#2563eb">Xem chi tiết →</a>
            </div>
            <div class="card-body">
                <table>
                    <thead><tr><th>Nhân viên</th><th>Số buổi</th><th>%</th><th>Dịch vụ</th></tr></thead>
                    <tbody>
                        ${staffNames.map(name => {
                const services = report[name];
                const buoi = Object.values(services).reduce((a, b) => a + b, 0);
                const pct = totalBuoi > 0 ? ((buoi / totalBuoi) * 100).toFixed(0) : 0;
                const svcList = Object.keys(services);
                return `<tr onclick="showEmployeeDetail('${name}')" style="cursor:pointer">
                                <td>
                                    <div style="display:flex;align-items:center;gap:8px">
                                        <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${getEmployeeColor(name)}"></span>
                                        <strong>${name}</strong>
                                    </div>
                                </td>
                                <td><strong>${buoi}</strong></td>
                                <td><span class="badge">${pct}%</span></td>
                                <td style="font-size:0.82rem;color:#94a3b8">${svcList.slice(0, 2).join(', ')}${svcList.length > 2 ? '...' : ''}</td>
                            </tr>`;
            }).join('')}
                    </tbody>
                </table>
            </div>
        </div>`;
        }

        function renderDashboard() {
            const c = load('customers');
            const cMap = {}; c.forEach(x => cMap[x.id] = x.name);
            const s = load('services').map(sv => ({ 
                ...sv, 
                customerName: cMap[sv.customerId] || 'N/A', 
                remaining: Number(sv.totalSessions || 0) - Number(sv.doneSessions || 0), 
                debt: Number(sv.price || 0) - Number(sv.paid || 0) 
            }));
            const revenue = s.reduce((a, b) => a + Number(b.paid || 0), 0);
            const debt = s.reduce((a, b) => a + Math.max(0, Number(b.debt || 0)), 0);
            const active = s.filter(x => x.status === 'Đang làm').length;
            const nearEnd = s.filter(x => x.status === 'Đang làm' && x.remaining <= 2 && x.remaining > 0);
            document.getElementById('cCount').textContent = c.length;

            document.getElementById('pageContent').innerHTML = `
    <div class="page active" id="page-dashboard">
        <div class="stats">
            <div class="stat"><div class="stat-icon" style="background:#eff6ff;color:#2563eb"><i class="fas fa-users"></i></div><div><div class="stat-num">${c.length}</div><div class="stat-label">Tổng khách hàng</div></div></div>
            <div class="stat"><div class="stat-icon" style="background:#ecfdf5;color:#059669"><i class="fas fa-dollar-sign"></i></div><div><div class="stat-num">${fmt(revenue)}</div><div class="stat-label">Tổng doanh thu</div></div></div>
            <div class="stat"><div class="stat-icon" style="background:#fef2f2;color:#dc2626"><i class="fas fa-exclamation-triangle"></i></div><div><div class="stat-num">${fmt(debt)}</div><div class="stat-label">Khách còn nợ</div></div></div>
            <div class="stat"><div class="stat-icon" style="background:#fffbeb;color:#d97706"><i class="fas fa-spinner"></i></div><div><div class="stat-num">${active}</div><div class="stat-label">DV đang thực hiện</div></div></div>
        </div>
        <div class="grid-2">
            <div class="card"><div class="card-header"><h3><i class="fas fa-chart-line"></i> Biểu đồ doanh thu</h3></div><div class="card-body"><canvas id="chart" height="200"></canvas></div></div>
        <div class="card"><div class="card-header"><h3><i class="fas fa-bell"></i> Thông báo</h3></div><div class="card-body">${nearEnd.length === 0 ? '<div style="text-align:center;padding:20px;color:#94a3b8">✅ Không có thông báo</div>' : nearEnd.map(n => '<div style="display:flex;gap:10px;padding:8px"><div style="width:34px;height:34px;border-radius:50%;background:#fffbeb;display:flex;align-items:center;justify-content:center;color:#d97706"><i class="fas fa-clock"></i></div><div><div style="font-weight:600">Sắp hết buổi</div><div style="font-size:0.8rem;color:#475569">' + n.customerName + ' - ' + n.name + ': còn ' + n.remaining + ' buổi</div></div></div>').join('')}</div></div>
        <div class="card" style="margin-bottom:24px"><div class="card-header"><h3><i class="fas fa-database"></i> Dữ liệu</h3></div><div class="card-body" style="display:flex;gap:12px;flex-wrap:wrap"><button class="btn btn-primary" onclick="backupData()"><i class="fas fa-download"></i> Sao lưu</button><button class="btn btn-outline" onclick="restoreData()"><i class="fas fa-upload"></i> Khôi phục</button><button class="btn btn-outline" style="border-color:#2563eb;color:#2563eb" onclick="openCloudModal()"><i class="fas fa-cloud"></i> Đồng bộ Cloud</button><button class="btn btn-outline" onclick="openSnapModal()"><i class="fas fa-clock-rotate-left"></i> Bản sao tự động</button></div></div>
        </div>
        <div class="card"><div class="card-header"><h3><i class="fas fa-clock"></i> Khách sắp hết buổi</h3></div><div class="card-body"><table><thead><tr><th>KH</th><th>DV</th><th>Đã làm</th><th>Còn</th><th>NV</th><th></th></tr></thead><tbody>${nearEnd.length === 0 ? '<tr><td colspan="6" style="padding:20px;text-align:center;color:#94a3b8">Không có</td></tr>' : nearEnd.map(s => `<tr><td><div class="name-cell"><div class="av-sm">${s.customerName ? s.customerName[0] : '?'}</div><div class="name">${s.customerName}</div></div></td><td>${s.name}</td><td>${s.doneSessions}/${s.totalSessions}</td><td><span class="status status-green">${s.remaining} buổi</span></td><td>${s.staff || '---'}</td><td><button class="btn" style="padding:4px 8px;background:#e8f5e9;color:#2e7d32;font-size:0.8rem" onclick="openCompleteSession(${s.id})"><i class="fas fa-check"></i> Hoàn thành</button> <button class="btn btn-outline" style="padding:4px 8px;font-size:0.8rem" onclick="editSvc(${s.id})"><i class="fas fa-edit"></i></button></td></tr>`).join('')}</tbody></table></div></div>
        ${renderEmployeeStats()}
    </div>`;

            // Chart - Tính doanh thu theo tháng dựa trên session logs
            setTimeout(() => {
                const ctx = document.getElementById('chart');
                if (ctx && window.Chart) {
                    const labels = [], data = [];
                    const now = new Date();
                    const last6Months = [];
                    for (let i = 5; i >= 0; i--) {
                        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                        labels.push(['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12'][d.getMonth()] + ' ' + d.getFullYear());
                        last6Months.push(d.toISOString().substring(0, 7));
                        data.push(0);
                    }

                    // Build service map for per-session revenue
                    const svMap = {};
                    s.forEach(sv => {
                        svMap[sv.id] = sv;
                    });

                    // Method 1: Use session logs for accurate monthly revenue
                    const sessionLogs = load('sessionLogs');
                    if (sessionLogs.length > 0) {
                        sessionLogs.forEach(log => {
                            if (!log.date || !log.serviceId) return;
                            const logMonth = (log.date || '').substring(0, 7);
                            const idx = last6Months.indexOf(logMonth);
                            if (idx >= 0) {
                                const sv = svMap[log.serviceId];
                                if (sv && Number(sv.totalSessions) > 0) {
                                    // Revenue per session = total price / total sessions
                                    const revenuePerSession = Number(sv.price || 0) / Number(sv.totalSessions);
                                    data[idx] += revenuePerSession;
                                }
                            }
                        });
                    }

                    // Method 2: Fallback - if no session logs, use service startDate
                    const hasData = data.some(v => v > 0);
                    if (!hasData) {
                        s.forEach(sv => {
                            const startDate = sv.startDate || '';
                            const paid = Number(sv.paid || 0);
                            if (startDate && paid > 0) {
                                const svMonth = parseMonthFromDateStr(startDate);
                                if (svMonth) {
                                    const idx = last6Months.indexOf(svMonth);
                                    if (idx >= 0) data[idx] += paid;
                                }
                            }
                        });
                    }

                    // Method 3: If still no data, spread all revenue evenly across months with services
                    const hasData2 = data.some(v => v > 0);
                    if (!hasData2 && s.length > 0) {
                        const totalPaid = s.reduce((sum, sv) => sum + Number(sv.paid || 0), 0);
                        if (totalPaid > 0) {
                            // Distribute revenue across months based on service dates or evenly
                            const servicesWithDates = s.filter(sv => sv.startDate);
                            if (servicesWithDates.length > 0) {
                                // Find all unique months from service dates
                                const allMonths = {};
                                servicesWithDates.forEach(sv => {
                                    const m = parseMonthFromDateStr(sv.startDate);
                                    if (m) {
                                        if (!allMonths[m]) allMonths[m] = 0;
                                        allMonths[m] += Number(sv.paid || 0);
                                    }
                                });
                                // Map to last 6 months - put older revenue in first month
                                Object.keys(allMonths).forEach(m => {
                                    let idx = last6Months.indexOf(m);
                                    if (idx < 0 && m < last6Months[0]) {
                                        idx = 0; // Aggregate older revenue into first visible month
                                    }
                                    if (idx >= 0) data[idx] += allMonths[m];
                                });
                            }
                        }
                    }

                    // Round data values
                    for (let i = 0; i < data.length; i++) {
                        data[i] = Math.round(data[i]);
                    }

                    if (dashboardChart) {
                        try {
                            dashboardChart.destroy();
                        } catch (e) {
                            console.error('Error destroying chart:', e);
                        }
                    }
                    dashboardChart = new Chart(ctx, { type: 'bar', data: { labels, datasets: [{ label: 'Doanh thu', data, backgroundColor: 'rgba(37,99,235,0.7)', borderRadius: 6 }] }, options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { callback: v => v >= 1000000 ? (v / 1000000).toFixed(1) + 'M' : v >= 1000 ? (v / 1000).toFixed(0) + 'K' : v } } } } });
                }
            }, 50);
        }

        function renderCustomers() {
            let c = load('customers');
            const sv = load('services');
            const debtMap = {}, svCount = {};
            sv.forEach(s => { debtMap[s.customerId] = (debtMap[s.customerId] || 0) + Math.max(0, s.price - s.paid); svCount[s.customerId] = (svCount[s.customerId] || 0) + 1; });
            const name = (document.getElementById('fCusName') || {}).value || '';
            const gender = (document.getElementById('fCusGender') || {}).value || '';
            c = c.filter(x => !name || x.name.toLowerCase().includes(name.toLowerCase()) || x.phone.includes(name));
            c = c.filter(x => !gender || x.gender === gender);
            const sort = (document.getElementById('fCusSort') || {}).value || 'newest';
            c.sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'vi') : sort === 'oldest' ? new Date(a.createdAt) - new Date(b.createdAt) : new Date(b.createdAt) - new Date(a.createdAt));
            document.getElementById('cCount').textContent = load('customers').length;

            const badge = document.getElementById('cusBadge');
            if (badge) badge.textContent = c.length + ' KH';
            const tbody = document.getElementById('cusTbody');
            if (tbody) {
                tbody.innerHTML = c.length === 0 ? '<tr><td colspan="7" style="padding:20px;text-align:center;color:#94a3b8">Không có KH</td></tr>' : c.map(x => `<tr><td><div class="name-cell"><div class="av-sm">${x.name[0]}</div><div><div class="name">${x.name}</div><div class="phone">${x.phone}</div></div></td><td>${x.phone}</td><td>${dmy(x.dob)}</td><td>${x.gender || '---'}</td><td>${svCount[x.id] ? `<span class="badge">${svCount[x.id]} DV</span>` : '---'}</td><td>${debtMap[x.id] > 0 ? `<span class="status status-red">${fmt(debtMap[x.id])}</span>` : '---'}</td><td><button class="btn" style="padding:4px 8px;background:#e8f5e9;color:#2e7d32" onclick="viewCus(${x.id})" title="Xem"><i class="fas fa-eye"></i></button> <button class="btn" style="padding:4px 8px;background:#eff6ff;color:#2563eb" onclick="editCus(${x.id})"><i class="fas fa-edit"></i></button> <button class="btn" style="padding:4px 8px;background:#fef2f2;color:#dc2626" onclick="delCus(${x.id})"><i class="fas fa-trash"></i></button></td></tr>`).join('');
            }
        }

        function renderCusFull() {
            let c = load('customers');
            const sv = load('services');
            const debtMap = {}, svCount = {};
            sv.forEach(s => { debtMap[s.customerId] = (debtMap[s.customerId] || 0) + Math.max(0, s.price - s.paid); svCount[s.customerId] = (svCount[s.customerId] || 0) + 1; });
            document.getElementById('cCount').textContent = load('customers').length;

            document.getElementById('pageContent').innerHTML = `
    <div class="page active" id="page-customers">
        <div class="card"><div class="card-header"><h3><i class="fas fa-filter"></i> Bộ lọc</h3><button class="btn btn-primary" onclick="addCus()"><i class="fas fa-plus"></i> Thêm KH</button></div><div class="card-body"><div class="filter-grid">
            <div class="form-group"><label>Tìm</label><input class="form-control" id="fCusName" placeholder="Tên, SĐT..." oninput="filterCus()"></div>
            <div class="form-group"><label>Giới tính</label><select class="form-control" id="fCusGender" onchange="filterCus()"><option value="">Tất cả</option><option>Nam</option><option>Nữ</option></select></div>
            <div class="form-group"><label>Sắp xếp</label><select class="form-control" id="fCusSort" onchange="filterCus()"><option value="newest">Mới</option><option value="oldest">Cũ</option><option value="name">A-Z</option></select></div>
        </div></div></div>
        <div class="card"><div class="card-header"><h3><i class="fas fa-list"></i> Danh sách</h3><span class="badge" id="cusBadge">${c.length} KH</span></div><div class="card-body"><table><thead><tr><th>Tên</th><th>SĐT</th><th>Ngày sinh</th><th>GT</th><th>DV</th><th>Nợ</th><th></th></tr></thead><tbody id="cusTbody">${c.length === 0 ? '<tr><td colspan="7" style="padding:20px;text-align:center;color:#94a3b8">Không có KH</td></tr>' : c.map(x => `<tr><td><div class="name-cell"><div class="av-sm">${x.name[0]}</div><div><div class="name">${x.name}</div><div class="phone">${x.phone}</div></div></td><td>${x.phone}</td><td>${dmy(x.dob)}</td><td>${x.gender || '---'}</td><td>${svCount[x.id] ? `<span class="badge">${svCount[x.id]} DV</span>` : '---'}</td><td>${debtMap[x.id] > 0 ? `<span class="status status-red">${fmt(debtMap[x.id])}</span>` : '---'}</td><td><button class="btn" style="padding:4px 8px;background:#e8f5e9;color:#2e7d32" onclick="viewCus(${x.id})" title="Xem"><i class="fas fa-eye"></i></button> <button class="btn" style="padding:4px 8px;background:#eff6ff;color:#2563eb" onclick="editCus(${x.id})"><i class="fas fa-edit"></i></button> <button class="btn" style="padding:4px 8px;background:#fef2f2;color:#dc2626" onclick="delCus(${x.id})"><i class="fas fa-trash"></i></button></td></tr>`).join('')}</tbody></table></div></div>
    </div>`;
        }

        function filterCus() {
            renderCustomers();
        }

        // === XEM CHI TIẾT KH ===
        function viewCus(id) {
            const c = load('customers').find(x => x.id === id);
            if (!c) { toast('Không tìm thấy!', 'error'); return; }
            const sv = load('services').filter(s => s.customerId === id);
            const totalPaid = sv.reduce((s, x) => s + (x.paid || 0), 0);
            const totalDebt = sv.reduce((s, x) => s + Math.max(0, (x.price || 0) - (x.paid || 0)), 0);

            // Get session logs for this customer
            const logs = getSessionLogsByCustomer(id);
            const staffStats = {};
            logs.forEach(l => {
                staffStats[l.staff] = (staffStats[l.staff] || 0) + 1;
            });
            const staffHtml = Object.keys(staffStats).length === 0 ? '' :
                Object.keys(staffStats).map(name =>
                    `<span class="badge" style="margin-right:4px">${name}: ${staffStats[name]} buổi</span>`
                ).join('');

            const svHtml = sv.length === 0 ? '<div style="color:#94a3b8;padding:8px">Chưa có dịch vụ</div>' :
                sv.map(x => {
                    const svLogs = logs.filter(l => l.serviceId === x.id);
                    const svStaffStats = {};
                    svLogs.forEach(l => { svStaffStats[l.staff] = (svStaffStats[l.staff] || 0) + 1; });
                    const svStaffHtml = Object.keys(svStaffStats).map(n => `${n}: ${svStaffStats[n]}buổi`).join(', ');
                    return `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #f1f5f9;font-size:0.85rem">
                        <div>
                            <span>${x.name} (${x.doneSessions}/${x.totalSessions} buổi)</span>
                            <div style="font-size:0.78rem;color:#94a3b8;margin-top:2px">
                                ${svStaffHtml ? `<i class="fas fa-user"></i> ${svStaffHtml}` : ''}
                            </div>
                        </div>
                        <div style="display:flex;align-items:center;gap:8px">
                            <span style="color:${x.price - x.paid > 0 ? '#dc2626' : '#059669'}">${fmt(x.price - x.paid)}</span>
                            ${x.doneSessions < x.totalSessions ? `<button class="btn" style="padding:3px 6px;background:#e8f5e9;color:#2e7d32;font-size:0.75rem" onclick="closeM('dynamicModal');openCompleteSession(${x.id})"><i class="fas fa-check"></i></button>` : ''}
                            <button class="btn" style="padding:3px 6px;background:#eff6ff;color:#2563eb;font-size:0.75rem" onclick="showSessionHistory(${x.id})"><i class="fas fa-history"></i></button>
                        </div>
                    </div>`;
                }).join('');
            const html = `
                <div style="text-align:center;padding:16px">
                    <div style="width:64px;height:64px;border-radius:50%;background:#2563eb;color:white;display:flex;align-items:center;justify-content:center;font-size:1.6rem;font-weight:700;margin:0 auto 12px">${c.name[0]}</div>
                    <div style="font-size:1.1rem;font-weight:700">${c.name}</div>
                    <div style="color:#94a3b8;font-size:0.85rem">${c.phone}</div>
                </div>
                <div style="margin:12px 0;display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.88rem">
                    <div><strong>Ngày sinh:</strong> ${dmy(c.dob)}</div>
                    <div><strong>Giới tính:</strong> ${c.gender || '---'}</div>
                    <div style="grid-column:1/-1"><strong>Địa chỉ:</strong> ${c.address || '---'}</div>
                    <div style="grid-column:1/-1"><strong>Ghi chú:</strong> ${c.note || '---'}</div>
                    <div><strong>Ngày tạo:</strong> ${dmy(c.createdAt)}</div>
                    <div><strong>Tổng DV:</strong> ${sv.length}</div>
                    <div style="color:#059669"><strong>Đã TT:</strong> ${fmt(totalPaid)}</div>
                    <div style="color:#dc2626"><strong>Còn nợ:</strong> ${fmt(totalDebt)}</div>
                </div>
                ${staffHtml ? `<div style="margin:8px 0;display:flex;gap:4px;flex-wrap:wrap;font-size:0.82rem"><strong>NV thực hiện:</strong> ${staffHtml}</div>` : ''}
                <div style="margin-top:12px">
                    <div style="font-weight:600;margin-bottom:6px"><i class="fas fa-concierge-bell"></i> Dịch vụ đã mua:</div>
                    ${svHtml}
                </div>
                ${logs.length > 0 ? `
                <div style="margin-top:16px">
                    <div style="font-weight:600;margin-bottom:6px"><i class="fas fa-history"></i> Lịch sử các buổi:</div>
                    ${logs.slice(0, 10).map(l => `
                        <div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #f1f5f9;font-size:0.82rem">
                            <span>${l.serviceName}</span>
                            <span style="color:#94a3b8">${dmy(l.date)} - ${l.staff}</span>
                        </div>
                    `).join('')}
                    ${logs.length > 10 ? `<div style="text-align:center;padding:8px;color:#94a3b8;font-size:0.8rem">...và ${logs.length - 10} buổi khác</div>` : ''}
                </div>` : ''}
            `;
            showModal('Thông tin khách hàng', html);
        }

        // === COMPLETE SESSION MODAL ===
        function openCompleteSession(serviceId) {
            const sv = load('services').find(x => x.id === serviceId);
            if (!sv) { toast('Không tìm thấy dịch vụ!', 'error'); return; }
            if (sv.doneSessions >= sv.totalSessions) { toast('Dịch vụ đã hoàn thành đủ buổi!', 'warning'); return; }
            if (sv.status === 'Tạm dừng') { toast('Dịch vụ đang tạm dừng!', 'warning'); return; }

            document.getElementById('csServiceId').value = serviceId;
            document.getElementById('csServiceInfo').textContent = `${sv.name} - Buổi ${sv.doneSessions + 1}/${sv.totalSessions}`;
            document.getElementById('csStaff').value = sv.staff || '';
            document.getElementById('csDate').value = today();
            document.getElementById('csNote').value = '';
            openM('completeSessionModal');
        }

        function saveCompleteSession() {
            try {
                const serviceId = parseInt(document.getElementById('csServiceId').value);
                const staff = document.getElementById('csStaff').value.trim();
                const date = document.getElementById('csDate').value;
                const note = document.getElementById('csNote').value.trim();

                if (!staff) { toast('Nhập tên nhân viên!', 'error'); return; }
                if (!date) { toast('Chọn ngày thực hiện!', 'error'); return; }

                const success = addSession(serviceId, staff, date, note);
                if (success) {
                    closeM('completeSessionModal');
                    // Refresh current view
                    const activePage = document.querySelector('.nav-item.active');
                    if (activePage) go(activePage.dataset.page);
                }
            } catch (err) {
                console.error('Lỗi hoàn thành buổi:', err);
                toast('Lỗi khi lưu buổi: ' + err.message, 'error');
            }
        }

        function showModal(title, bodyHtml) {
            const existing = document.getElementById('dynamicModal');
            if (existing) existing.remove();
            const m = document.createElement('div');
            m.id = 'dynamicModal';
            m.className = 'modal active';
            m.innerHTML = `
                <div class="modal-bg" onclick="this.parentElement.remove()"></div>
                <div class="modal-content" style="max-width:500px">
                    <div class="modal-header">
                        <h3>${title}</h3>
                        <button class="modal-close" onclick="this.closest('.modal').remove()"><i class="fas fa-times"></i></button>
                    </div>
                    <div class="modal-body">${bodyHtml}</div>
                </div>
            `;
            document.body.appendChild(m);
        }

        function addCus() {
            document.getElementById('mCusTitle').textContent = 'Thêm KH';
            document.getElementById('mCusSave').textContent = 'Lưu';
            ['cusId', 'cusName', 'cusPhone', 'cusDob', 'cusGender', 'cusAddr', 'cusNote'].forEach(id => document.getElementById(id).value = '');
            openM('cusModal');
        }
        function editCus(id) {
            const c = load('customers').find(x => x.id == id);
            if (!c) { toast('Không tìm thấy!', 'error'); return; }
            document.getElementById('mCusTitle').textContent = 'Sửa KH';
            document.getElementById('mCusSave').textContent = 'Cập nhật';
            document.getElementById('cusId').value = id;
            document.getElementById('cusName').value = c.name;
            document.getElementById('cusPhone').value = c.phone;
            document.getElementById('cusDob').value = c.dob || '';
            document.getElementById('cusGender').value = c.gender || '';
            document.getElementById('cusAddr').value = c.address || '';
            document.getElementById('cusNote').value = c.note || '';
            openM('cusModal');
        }
        // === VALIDATION HELPERS ===
        function validatePhone(phone) {
            return /^0\d{9}$/.test(phone);
        }
        function isPhoneDuplicate(phone, excludeId) {
            const c = load('customers');
            return c.some(x => x.phone === phone && x.id != excludeId);
        }

        function saveCus() {
            if (_savingLock) return;
            _savingLock = true;
            try {
                const c = load('customers');
                const id = parseInt(document.getElementById('cusId').value) || 0;
                const data = { name: document.getElementById('cusName').value, phone: document.getElementById('cusPhone').value, dob: document.getElementById('cusDob').value, gender: document.getElementById('cusGender').value, address: document.getElementById('cusAddr').value, note: document.getElementById('cusNote').value };
                if (!data.name || !data.phone) { toast('Nhập đủ thông tin!', 'error'); _savingLock = false; return; }
                if (!validatePhone(data.phone)) { toast('SĐT không hợp lệ! Phải 10 số, bắt đầu bằng 0', 'error'); _savingLock = false; return; }
                if (isPhoneDuplicate(data.phone, id || 0)) { toast('SĐT đã tồn tại trong hệ thống!', 'error'); _savingLock = false; return; }
                if (id) { const idx = c.findIndex(x => x.id == id); if (idx >= 0) { data.id = id; data.createdAt = c[idx].createdAt; c[idx] = data; } }
                else { data.id = genId(c); data.createdAt = today(); c.push(data); }
                save('customers', c);
                const action = id ? 'Đã cập nhật!' : 'Đã thêm!';
                toast(action);
                closeM('cusModal');
                renderCustomers();
            } finally {
                setTimeout(() => { _savingLock = false; }, 500);
            }
        }
        function delCus(id) {
            if (!confirm('Xóa KH này? Toàn bộ dịch vụ và lịch hẹn liên quan sẽ bị xóa.')) return;
            let sv = load('services'); sv = sv.filter(x => x.customerId != id); save('services', sv);
            let sl = load('sessionLogs'); sl = sl.filter(x => x.customerId != id); save('sessionLogs', sl);
            let a = load('appointments'); a = a.filter(x => x.customerId != id); save('appointments', a);
            let c = load('customers'); c = c.filter(x => x.id != id); save('customers', c);
            toast('Đã xóa!');
            renderCustomers();
        }

        // === LOADING SPINNER ===
        function showLoading() {
            document.getElementById('loadingOverlay').classList.add('active');
        }
        function hideLoading() {
            document.getElementById('loadingOverlay').classList.remove('active');
        }

        // === SAO LƯU TỰ ĐỘNG (IndexedDB, giữ 14 bản hằng ngày + 10 bản an toàn) ===
        function snapOpen() {
            return new Promise((resolve, reject) => {
                if (!window.indexedDB) return reject(new Error('Trình duyệt không hỗ trợ IndexedDB'));
                const r = indexedDB.open('lb_snapshots', 1);
                r.onupgradeneeded = () => r.result.createObjectStore('snaps', { keyPath: 'id' });
                r.onsuccess = () => resolve(r.result);
                r.onerror = () => reject(r.error);
            });
        }
        function snapReq(db, mode, fn) {
            return new Promise((resolve, reject) => {
                const tx = db.transaction('snaps', mode);
                const req = fn(tx.objectStore('snaps'));
                tx.oncomplete = () => resolve(req ? req.result : undefined);
                tx.onerror = () => reject(tx.error);
                tx.onabort = () => reject(tx.error);
            });
        }
        function collectAllData() {
            const d = {};
            SYNC_KEYS.forEach(k => { d[k] = load(k); });
            return d;
        }
        async function takeSnapshot(kind, label) {
            try {
                const db = await snapOpen();
                const id = Date.now() + '-' + kind;
                await snapReq(db, 'readwrite', st => st.put({
                    id: id, kind: kind, label: label || '', createdAt: new Date().toISOString(), data: collectAllData()
                }));
                const all = await snapReq(db, 'readonly', st => st.getAll());
                for (const [k, keep] of [['auto', 14], ['safety', 10]]) {
                    const list = all.filter(x => x.kind === k).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1);
                    for (const x of list.slice(keep)) await snapReq(db, 'readwrite', st => st.delete(x.id));
                }
                db.close();
                return id;
            } catch (e) {
                console.warn('Không tạo được bản sao tự động:', e);
                return null;
            }
        }
        async function autoSnapshotDaily() {
            if (localStorage.getItem('lb_last_auto_snap') === today()) return;
            if (localStorage.getItem('lb_seed_only') === '1') return;
            if (!SYNC_KEYS.some(k => load(k).length > 0)) return;
            if (await takeSnapshot('auto', 'Tự động hằng ngày')) localStorage.setItem('lb_last_auto_snap', today());
        }
        async function getSnapshot(id) {
            const db = await snapOpen();
            const s = await snapReq(db, 'readonly', st => st.get(id));
            db.close();
            return s;
        }
        async function openSnapModal() {
            openM('snapModal');
            const box = document.getElementById('snapList');
            box.innerHTML = '<div style="color:#64748b">Đang tải...</div>';
            try {
                const db = await snapOpen();
                const all = await snapReq(db, 'readonly', st => st.getAll());
                db.close();
                all.sort((a, b) => a.createdAt < b.createdAt ? 1 : -1);
                if (!all.length) {
                    box.innerHTML = '<div style="color:#64748b">Chưa có bản sao tự động nào. Bản đầu tiên được tạo khi bạn mở web có dữ liệu thật.</div>';
                    return;
                }
                box.innerHTML = all.map(s => {
                    const n = k => (s.data && s.data[k] ? s.data[k].length : 0);
                    const kind = s.kind === 'auto' ? 'Tự động hằng ngày' : (s.label || 'Bản an toàn');
                    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #e2e8f0">
                        <div><strong>${new Date(s.createdAt).toLocaleString('vi-VN')}</strong><br>
                        <span style="font-size:0.8rem;color:#64748b">${kind} · ${n('customers')} KH · ${n('services')} DV · ${n('appointments')} lịch hẹn</span></div>
                        <div style="display:flex;gap:6px;flex-shrink:0">
                        <button class="btn btn-outline" onclick="downloadSnapshot('${s.id}')">Tải</button>
                        <button class="btn btn-primary" onclick="restoreSnapshot('${s.id}')">Khôi phục</button></div></div>`;
                }).join('');
            } catch (e) {
                box.innerHTML = '<div style="color:#dc2626">Không đọc được bản sao: ' + (e.message || e) + '</div>';
            }
        }
        async function downloadSnapshot(id) {
            const s = await getSnapshot(id);
            if (!s) { toast('Không tìm thấy bản sao!', 'error'); return; }
            const blob = new Blob([JSON.stringify({ ...s.data, exportDate: s.createdAt }, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `spa-backup-${s.createdAt.split('T')[0]}.json`;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }
        async function restoreSnapshot(id) {
            const s = await getSnapshot(id);
            if (!s) { toast('Không tìm thấy bản sao!', 'error'); return; }
            const n = s.data.customers ? s.data.customers.length : 0;
            if (!confirm(`Khôi phục bản ngày ${new Date(s.createdAt).toLocaleString('vi-VN')} (${n} KH)?\nDữ liệu hiện tại sẽ bị thay thế (có tự sao lưu lại trước khi thay).`)) return;
            await takeSnapshot('safety', 'Trước khi khôi phục bản sao');
            closeM('snapModal');
            applyRestore(s.data);
        }

        // Nhắc sao lưu ra file khi chưa bật Cloud
        function checkBackupReminder() {
            if (cloudConfig().enabled) return;
            if (localStorage.getItem('lb_seed_only') === '1' || !load('customers').length) return;
            if (localStorage.getItem('lb_remind_snooze') === today()) return;
            const last = localStorage.getItem('lb_last_backup');
            const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
            if (days !== null && days < 7) return;
            if (document.getElementById('backupBanner')) return;
            const el = document.createElement('div');
            el.id = 'backupBanner';
            el.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:9999;max-width:340px;background:#fffbeb;border:1px solid #fcd34d;color:#92400e;padding:12px 14px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.15);font-size:.85rem';
            el.innerHTML = `<div style="margin-bottom:8px"><strong>Dữ liệu chỉ lưu trên máy này.</strong> ${days === null ? 'Chưa từng sao lưu ra file.' : 'Đã ' + days + ' ngày chưa sao lưu ra file.'} Xóa dữ liệu duyệt web là mất hết khách hàng.</div>
                <div style="display:flex;gap:8px"><button class="btn btn-primary" onclick="backupData()">Sao lưu ngay</button><button class="btn btn-outline" onclick="snoozeBackupBanner()">Để sau</button></div>`;
            document.body.appendChild(el);
        }
        function removeBackupBanner() {
            const el = document.getElementById('backupBanner');
            if (el) el.remove();
        }
        function snoozeBackupBanner() {
            localStorage.setItem('lb_remind_snooze', today());
            removeBackupBanner();
        }

        // === BACKUP & RESTORE ===
        function backupData() {
            const data = {
                customers: load('customers'),
                services: load('services'),
                history: load('history'),
                sessionLogs: load('sessionLogs'),
                appointments: load('appointments'),
                exportDate: new Date().toISOString()
            };
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `spa-backup-${today()}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            localStorage.setItem('lb_last_backup', new Date().toISOString());
            removeBackupBanner();
            toast('Sao lưu thành công!');
        }

        function restoreData() {
            document.getElementById('restoreFile').click();
        }

        function applyRestore(data) {
            showLoading();
            setTimeout(() => {
                SYNC_KEYS.forEach(k => save(k, data[k] || []));
                hideLoading();
                toast(`Đã khôi phục ${(data.customers || []).length} KH thành công!`);
                const activePage = document.querySelector('.nav-item.active');
                if (activePage) go(activePage.dataset.page);
                else renderDashboard();
            }, 300);
        }

        function handleRestoreFile(event) {
            const file = event.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = function (e) {
                try {
                    const data = JSON.parse(e.target.result);
                    if (!data.customers) { toast('File không hợp lệ!', 'error'); return; }
                    if (!confirm(`Khôi phục sẽ ghi đè toàn bộ dữ liệu hiện tại!\nHiện tại: ${load('customers').length} KH\nFile backup: ${data.customers.length} KH\nTiếp tục?`)) return;
                    takeSnapshot('safety', 'Trước khi khôi phục từ file').then(() => applyRestore(data));
                } catch (err) {
                    toast('File backup không hợp lệ!', 'error');
                }
            };
            reader.readAsText(file);
            event.target.value = '';
        }

        function renderServices() {
            let sv = load('services');
            const c = load('customers'); const cMap = {}; c.forEach(x => cMap[x.id] = x.name);
            sv = sv.map(s => ({ ...s, customerName: cMap[s.customerId] || 'N/A', remaining: s.totalSessions - s.doneSessions, debt: s.price - s.paid }));

            const pageServices = document.getElementById('page-services');
            if (!pageServices) {
                document.getElementById('pageContent').innerHTML = `
    <div class="page active" id="page-services">
        <div class="card"><div class="card-header"><h3><i class="fas fa-search"></i> Dịch vụ</h3><button class="btn btn-primary" onclick="addSvc()"><i class="fas fa-plus"></i> Thêm DV</button></div><div class="card-body"><div class="filter-grid">
            <div class="form-group"><label>KH</label><input class="form-control" id="fSvcName" placeholder="Tên KH..." oninput="renderServices()"></div>
            <div class="form-group"><label>Trạng thái</label><select class="form-control" id="fSvcStatus" onchange="renderServices()"><option value="">Tất cả</option><option>Đang làm</option><option>Hoàn thành</option><option>Tạm dừng</option></select></div>
        </div></div></div>
        <div class="card"><div class="card-body"><table><thead><tr><th>KH</th><th>DV</th><th>Buổi</th><th>Đã làm</th><th>Còn</th><th>Giá</th><th>Đã TT</th><th>Thiếu</th><th>TT</th><th>NV</th><th></th></tr></thead><tbody id="svcTbody"></tbody></table></div></div>
    </div>`;
            }

            const fName = (document.getElementById('fSvcName') || {}).value || '';
            const fStatus = (document.getElementById('fSvcStatus') || {}).value || '';
            sv = sv.filter(s => !fName || (s.customerName || '').toLowerCase().includes(fName.toLowerCase()));
            sv = sv.filter(s => !fStatus || s.status === fStatus);

            const tbody = document.getElementById('svcTbody');
            if (tbody) {
                tbody.innerHTML = sv.length === 0 ? '<tr><td colspan="11" style="padding:20px;text-align:center;color:#94a3b8">Không có DV</td></tr>' : sv.map(s => `<tr><td><strong>${s.customerName}</strong></td><td>${s.name}</td><td>${s.totalSessions}</td><td>${s.doneSessions}</td><td><span class="status ${s.status === 'Đang làm' ? 'status-green' : s.status === 'Hoàn thành' ? 'status-blue' : 'status-yellow'}">${s.remaining}</span></td><td>${fmt(s.price)}</td><td>${fmt(s.paid)}</td><td>${s.debt > 0 ? `<span class="status status-red">${fmt(s.debt)}</span>` : fmt(0)}</td><td><span class="status ${s.status === 'Đang làm' ? 'status-green' : s.status === 'Hoàn thành' ? 'status-blue' : 'status-yellow'}">${s.status}</span></td><td>${s.staff || '---'}</td><td>${s.doneSessions < s.totalSessions && s.status !== 'Tạm dừng' ? `<button class="btn" style="padding:4px 8px;background:#e8f5e9;color:#2e7d32;font-size:0.8rem" onclick="openCompleteSession(${s.id})"><i class="fas fa-check"></i></button> ` : ''}<button class="btn" style="padding:4px 8px;background:#eff6ff;color:#2563eb;font-size:0.8rem" onclick="editSvc(${s.id})"><i class="fas fa-edit"></i></button> <button class="btn" style="padding:4px 8px;background:#fef2f2;color:#dc2626;font-size:0.8rem" onclick="delSvc(${s.id})"><i class="fas fa-trash"></i></button> <button class="btn btn-outline" style="padding:4px 8px;font-size:0.8rem" onclick="showSessionHistory(${s.id})"><i class="fas fa-history"></i></button></td></tr>`).join('');
            }
        }

        function addSvc() {
            document.getElementById('svId').value = '';
            ['svName', 'svDate', 'svStaff', 'svNote'].forEach(id => document.getElementById(id).value = '');
            document.getElementById('svTotal').value = 1;
            document.getElementById('svDone').value = 0;
            document.getElementById('svPrice').value = 0;
            document.getElementById('svPaid').value = 0;
            document.getElementById('svStatus').value = 'Đang làm';
            initSearchSelect('svCus');
            document.getElementById('mSvcTitle').textContent = 'Thêm DV';
            document.getElementById('mSvcSave').textContent = 'Thêm';
            updateSvcSum();
            openM('svcModal');
        }
        function editSvc(id) {
            const sv = load('services').find(x => x.id === id);
            if (!sv) { toast('Không tìm thấy!', 'error'); return; }
            document.getElementById('svId').value = id;
            initSearchSelect('svCus', sv.customerId);
            document.getElementById('svName').value = sv.name;
            document.getElementById('svTotal').value = sv.totalSessions;
            document.getElementById('svDone').value = sv.doneSessions;
            document.getElementById('svPrice').value = sv.price;
            document.getElementById('svPaid').value = sv.paid;
            document.getElementById('svDate').value = sv.startDate || '';
            document.getElementById('svStaff').value = sv.staff || '';
            document.getElementById('svStatus').value = sv.status;
            document.getElementById('svNote').value = sv.note || '';
            document.getElementById('mSvcTitle').textContent = 'Sửa DV';
            document.getElementById('mSvcSave').textContent = 'Cập nhật';
            updateSvcSum();
            openM('svcModal');
        }
        function updateSvcSum() {
            const t = parseInt(document.getElementById('svTotal').value) || 0;
            const d = parseInt(document.getElementById('svDone').value) || 0;
            const p = parseInt(document.getElementById('svPrice').value) || 0;
            const a = parseInt(document.getElementById('svPaid').value) || 0;
            document.getElementById('svRemaining').textContent = Math.max(0, t - d) + ' buổi';
            document.getElementById('svDebt').textContent = fmt(Math.max(0, p - a));
        }
        function saveSvc() {
            if (_savingLock) return; // Prevent double-click
            _savingLock = true;
            try {
                const sv = load('services');
                const id = parseInt(document.getElementById('svId').value) || 0;
                const data = {
                    customerId: parseInt(document.getElementById('svCus').value),
                    name: document.getElementById('svName').value,
                    totalSessions: parseInt(document.getElementById('svTotal').value) || 1,
                    doneSessions: parseInt(document.getElementById('svDone').value) || 0,
                    price: parseInt(document.getElementById('svPrice').value) || 0,
                    paid: parseInt(document.getElementById('svPaid').value) || 0,
                    startDate: document.getElementById('svDate').value || '',
                    staff: document.getElementById('svStaff').value || '',
                    status: document.getElementById('svStatus').value,
                    note: document.getElementById('svNote').value || ''
                };
                if (!data.customerId || !data.name) { toast('Nhập đủ thông tin!', 'error'); _savingLock = false; return; }
                if (data.paid > data.price) { toast('Số tiền đã TT không thể lớn hơn tổng giá!', 'error'); _savingLock = false; return; }
                if (id) { const idx = sv.findIndex(x => x.id === id); if (idx >= 0) { data.id = id; sv[idx] = data; } }
                else { data.id = genId(sv); sv.push(data); }
                save('services', sv);
                toast(id ? 'Đã cập nhật!' : 'Đã thêm!');
                closeM('svcModal');
                renderServices();
            } finally {
                setTimeout(() => { _savingLock = false; }, 500); // Unlock after 500ms
            }
        }

        function delSvc(id) {
            if (!confirm('Xóa dịch vụ này?')) return;
            let sv = load('services'); sv = sv.filter(x => x.id !== id); save('services', sv);
            let sl = load('sessionLogs'); sl = sl.filter(x => x.serviceId !== id); save('sessionLogs', sl);
            toast('Đã xóa!');
            renderServices();
        }

        function renderHistory() {
            let h = load('history');
            h.sort((a, b) => b.timestamp > a.timestamp ? 1 : -1);
            document.getElementById('pageContent').innerHTML = `
    <div class="page active" id="page-history">
        <div class="card"><div class="card-header"><h3><i class="fas fa-history"></i> Lịch sử</h3><button class="btn btn-outline" onclick="if(confirm('Xóa lịch sử?')){save('history',[]);renderHistory();toast('Đã xóa!')}"><i class="fas fa-trash"></i> Xóa</button></div><div class="card-body">${h.length === 0 ? '<div style="text-align:center;padding:20px;color:#94a3b8">Chưa có lịch sử</div>' : h.map(x => `<div style="display:flex;gap:12px;padding:8px 0;border-bottom:1px solid #f1f5f9"><div style="color:#94a3b8;font-size:0.78rem;min-width:140px">${dmy(x.timestamp)}</div><div><strong>${x.action}</strong>${x.customerName ? ' - ' + x.customerName : ''}<br><small style="color:#94a3b8">${x.details || ''}</small></div></div>`).join('')}</div></div>
    </div>`;
        }

        // === APPOINTMENT CALENDAR STATE & LOGIC ===
        let aptViewMode = 'week'; // 'week', 'month', 'list'
        let aptCurrentDate = new Date();
        let aptSearchQuery = '';

        function setAptViewMode(mode) {
            aptViewMode = mode;
            renderAppointments();
        }

        function aptNav(direction) {
            if (direction === 'today') {
                aptCurrentDate = new Date();
            } else if (aptViewMode === 'week') {
                aptCurrentDate.setDate(aptCurrentDate.getDate() + (direction * 7));
            } else if (aptViewMode === 'month') {
                aptCurrentDate.setMonth(aptCurrentDate.getMonth() + direction);
            } else {
                aptCurrentDate.setDate(aptCurrentDate.getDate() + (direction * 7));
            }
            renderAppointments();
        }

        function formatDateISO(d) {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
        }

        function sendZaloApt(id) {
            const a = load('appointments');
            const apt = a.find(x => x.id === id);
            if (!apt) { toast('Không tìm thấy lịch hẹn!', 'error'); return; }

            const customers = load('customers');
            const c = customers.find(x => x.id === apt.customerId);
            const phone = c ? c.phone : '';

            if (!phone) {
                toast('Khách hàng này chưa có Số điện thoại!', 'warning');
                return;
            }

            const cleanPhone = phone.replace(/\D/g, '');
            const msg = `Chào ${apt.customerName || 'chị'}, Spa Labonita xin gửi lời nhắc chị có lịch hẹn ${apt.service ? '"' + apt.service + '"' : 'dịch vụ'} vào lúc ${apt.time || '09:00'} ngày ${dmy(apt.date)}. Trân trọng kính mời chị!`;

            if (navigator.clipboard) {
                navigator.clipboard.writeText(msg).then(() => {
                    toast('Đã sao chép tin nhắn nhắc lịch! Đang mở Zalo...', 'success');
                }).catch(() => {
                    toast('Đang mở Zalo...', 'info');
                });
            } else {
                toast('Đang mở Zalo...', 'info');
            }

            window.open(`https://zalo.me/${cleanPhone}`, '_blank');
        }

        function editApt(id) {
            const a = load('appointments');
            const apt = a.find(x => x.id === id);
            if (!apt) { toast('Không tìm thấy lịch hẹn!', 'error'); return; }

            const titleEl = document.querySelector('#aptModal .modal-header h3');
            if (titleEl) titleEl.textContent = 'Sửa lịch hẹn';

            document.getElementById('aptId').value = apt.id;
            initSearchSelect('aptCus', apt.customerId);
            document.getElementById('aptDate').value = apt.date || today();
            document.getElementById('aptTime').value = apt.time || '09:00';
            document.getElementById('aptService').value = apt.service || '';
            document.getElementById('aptNote').value = apt.note || '';
            openM('aptModal');
        }

        function addApt(defaultDate, defaultTime) {
            const titleEl = document.querySelector('#aptModal .modal-header h3');
            if (titleEl) titleEl.textContent = 'Thêm lịch hẹn';

            document.getElementById('aptId').value = '';
            initSearchSelect('aptCus');
            document.getElementById('aptDate').value = defaultDate || today();
            document.getElementById('aptTime').value = defaultTime || '09:00';
            document.getElementById('aptService').value = '';
            document.getElementById('aptNote').value = '';
            openM('aptModal');
        }

        function saveApt() {
            if (_savingLock) return;
            _savingLock = true;
            try {
                const a = load('appointments');
                const id = parseInt(document.getElementById('aptId').value) || 0;
                const cusId = parseInt(document.getElementById('aptCus').value) || 0;
                const c = load('customers').find(x => x.id === cusId);
                const data = {
                    customerId: cusId,
                    customerName: c ? c.name : '',
                    date: document.getElementById('aptDate').value,
                    time: document.getElementById('aptTime').value,
                    service: document.getElementById('aptService').value,
                    note: document.getElementById('aptNote').value,
                    status: 'scheduled'
                };
                if (!cusId || !data.date || !data.time) { toast('Nhập đủ thông tin ngày, giờ, KH!', 'error'); _savingLock = false; return; }
                if (id) {
                    const idx = a.findIndex(x => x.id === id);
                    if (idx >= 0) {
                        data.id = id;
                        data.status = a[idx].status || 'scheduled';
                        a[idx] = data;
                    }
                } else {
                    data.id = genId(a);
                    a.push(data);
                }
                save('appointments', a);
                toast(id ? 'Đã cập nhật!' : 'Đã thêm!');
                closeM('aptModal');
                renderAppointments();
            } finally {
                setTimeout(() => { _savingLock = false; }, 500);
            }
        }

        function doneApt(id) {
            const a = load('appointments');
            const idx = a.findIndex(x => x.id === id);
            if (idx >= 0) {
                a[idx].status = 'completed';
                save('appointments', a);
                toast('Hoàn thành lịch hẹn!');
                renderAppointments();
            }
        }

        function delApt(id) {
            if (!confirm('Xóa lịch hẹn này?')) return;
            const a = load('appointments').filter(x => x.id !== id);
            save('appointments', a);
            toast('Đã xóa!');
            renderAppointments();
        }

        function renderAppointments() {
            const allApts = load('appointments');
            const customers = load('customers');
            const cMap = {};
            customers.forEach(c => cMap[c.id] = c);

            const t = today();

            // Calculate overall stats
            const todayApts = allApts.filter(x => x.date === t);
            const upcomingApts = allApts.filter(x => x.date >= t && x.status !== 'completed');
            const overdueApts = allApts.filter(x => x.date < t && x.status !== 'completed');
            const completedApts = allApts.filter(x => x.status === 'completed');

            // Apply search filter if query entered
            const q = (aptSearchQuery || '').toLowerCase().trim();
            const filteredApts = allApts.filter(x => {
                if (!q) return true;
                const cName = (x.customerName || '').toLowerCase();
                const cPhone = (cMap[x.customerId] ? cMap[x.customerId].phone : '').toLowerCase();
                const svc = (x.service || '').toLowerCase();
                const note = (x.note || '').toLowerCase();
                return cName.includes(q) || cPhone.includes(q) || svc.includes(q) || note.includes(q);
            });

            // Prepare Period Title & View HTML
            let periodTitle = '';
            let calendarBodyHtml = '';

            if (aptViewMode === 'week') {
                // Get Monday of aptCurrentDate week
                const base = new Date(aptCurrentDate);
                const dayNum = base.getDay();
                const diffToMon = base.getDate() - dayNum + (dayNum === 0 ? -6 : 1);
                const monday = new Date(base.setDate(diffToMon));

                const weekDays = [];
                for (let i = 0; i < 7; i++) {
                    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
                    weekDays.push(d);
                }

                const d0Str = dmy(formatDateISO(weekDays[0]));
                const d6Str = dmy(formatDateISO(weekDays[6]));
                periodTitle = `Tuần (${d0Str} - ${d6Str})`;

                const dayNames = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

                const weekColsHtml = weekDays.map((d, idx) => {
                    const dateISO = formatDateISO(d);
                    const isToday = (dateISO === t);
                    const dayApts = filteredApts.filter(x => x.date === dateISO);
                    dayApts.sort((a, b) => (a.time || '00:00').localeCompare(b.time || '00:00'));

                    const dayCardsHtml = dayApts.length === 0
                        ? `<div style="text-align:center;padding:30px 8px;color:#94a3b8;font-size:0.8rem">
                             <i class="far fa-calendar-times" style="font-size:1.6rem;display:block;margin-bottom:6px;opacity:0.6"></i>
                             Chưa có lịch
                           </div>`
                        : dayApts.map(x => {
                            const cus = cMap[x.customerId];
                            const phone = cus ? cus.phone : '';
                            const isOverdue = (x.date < t && x.status !== 'completed');
                            const isDone = (x.status === 'completed');
                            const statusClass = isDone ? 'status-completed' : (isOverdue ? 'status-overdue' : 'status-scheduled');

                            return `
                            <div class="apt-card ${statusClass}">
                                <div class="apt-card-head">
                                    <span class="apt-card-time"><i class="far fa-clock"></i> ${x.time || '09:00'}</span>
                                    <span class="status ${isDone ? 'status-blue' : (isOverdue ? 'status-red' : 'status-green')}" style="font-size:0.7rem;padding:1px 6px">
                                        ${isDone ? 'Done' : (isOverdue ? 'Quá hạn' : 'Đã hẹn')}
                                    </span>
                                </div>
                                <div class="apt-card-cus" onclick="if(${x.customerId})viewCus(${x.customerId})" style="cursor:pointer" title="Xem thông tin KH">
                                    <i class="fas fa-user-circle" style="color:var(--primary);margin-right:2px"></i> ${x.customerName || 'N/A'}
                                </div>
                                ${phone ? `<div class="apt-card-phone"><i class="fas fa-phone-alt" style="font-size:0.7rem"></i> ${phone}</div>` : ''}
                                ${x.service ? `<div class="apt-card-svc"><i class="fas fa-spa" style="font-size:0.72rem"></i> ${x.service}</div>` : ''}
                                ${x.note ? `<div class="apt-card-note"><i class="far fa-comment-alt"></i> ${x.note}</div>` : ''}
                                <div class="apt-card-actions">
                                    ${!isDone ? `<button class="apt-action-btn btn-done" onclick="doneApt(${x.id})" title="Đánh dấu hoàn thành"><i class="fas fa-check"></i> Done</button>` : ''}
                                    <button class="apt-action-btn btn-zalo" onclick="sendZaloApt(${x.id})" title="Nhắn Zalo nhắc lịch"><i class="fas fa-paper-plane"></i> Zalo</button>
                                    <button class="apt-action-btn btn-edit" onclick="editApt(${x.id})" title="Sửa lịch hẹn"><i class="fas fa-edit"></i></button>
                                    <button class="apt-action-btn btn-del" onclick="delApt(${x.id})" title="Xóa lịch hẹn"><i class="fas fa-trash"></i></button>
                                </div>
                            </div>`;
                        }).join('');

                    return `
                    <div class="calendar-day-col ${isToday ? 'is-today' : ''}">
                        <div class="calendar-day-header ${isToday ? 'is-today-header' : ''}">
                            <div class="calendar-day-title">${dayNames[idx]}</div>
                            <div class="calendar-day-date">
                                ${d.getDate()}/${d.getMonth() + 1}
                                ${isToday ? `<span class="badge" style="background:#059669;color:white;font-size:0.65rem;margin-left:2px">Hôm nay</span>` : ''}
                            </div>
                        </div>
                        <div class="calendar-day-body">
                            ${dayCardsHtml}
                        </div>
                        <div style="padding:6px;border-top:1px solid var(--border,#e2e8f0)">
                            <button class="btn btn-outline" style="width:100%;padding:5px;font-size:0.76rem;border-style:dashed;color:#64748b" onclick="addApt('${dateISO}')">
                                <i class="fas fa-plus"></i> Thêm lịch
                            </button>
                        </div>
                    </div>`;
                }).join('');

                calendarBodyHtml = `<div class="calendar-week-grid">${weekColsHtml}</div>`;

            } else if (aptViewMode === 'month') {
                const year = aptCurrentDate.getFullYear();
                const month = aptCurrentDate.getMonth();
                periodTitle = `Tháng ${month + 1}/${year}`;

                const firstDayOfMonth = new Date(year, month, 1);
                const dayNum = firstDayOfMonth.getDay();
                const diffToMon = firstDayOfMonth.getDate() - dayNum + (dayNum === 0 ? -6 : 1);
                const startDate = new Date(firstDayOfMonth.setDate(diffToMon));

                const gridDays = [];
                for (let i = 0; i < 35; i++) {
                    gridDays.push(new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i));
                }

                const dayHdrs = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
                const monthHdrsHtml = dayHdrs.map(h => `<div class="calendar-month-hdr">${h}</div>`).join('');

                const monthCellsHtml = gridDays.map(d => {
                    const dateISO = formatDateISO(d);
                    const isOtherMonth = d.getMonth() !== month;
                    const isToday = (dateISO === t);
                    const dayApts = filteredApts.filter(x => x.date === dateISO);

                    const chipsHtml = dayApts.slice(0, 3).map(x => {
                        const isOverdue = (x.date < t && x.status !== 'completed');
                        const isDone = (x.status === 'completed');
                        const chipClass = isDone ? 'status-completed' : (isOverdue ? 'status-overdue' : '');

                        return `<div class="calendar-month-chip ${chipClass}" onclick="editApt(${x.id})" title="${x.time || '09:00'} - ${x.customerName}">
                            ${x.time || '09:00'} ${x.customerName}
                        </div>`;
                    }).join('');

                    const moreCount = dayApts.length > 3 ? `<div style="font-size:0.7rem;color:#2563eb;font-weight:600;margin-top:2px">+${dayApts.length - 3} lịch khác</div>` : '';

                    return `
                    <div class="calendar-month-cell ${isOtherMonth ? 'is-other' : ''} ${isToday ? 'is-today' : ''}">
                        <div class="calendar-month-num">
                            <span style="${isToday ? 'color:#2563eb' : ''}">${d.getDate()}</span>
                            <button class="btn btn-outline" style="padding:1px 4px;font-size:0.68rem;border:none" onclick="addApt('${dateISO}')" title="Thêm lịch hẹn ngày này"><i class="fas fa-plus"></i></button>
                        </div>
                        <div class="calendar-month-apts">
                            ${chipsHtml}
                            ${moreCount}
                        </div>
                    </div>`;
                }).join('');

                calendarBodyHtml = `
                <div class="calendar-month-grid">
                    ${monthHdrsHtml}
                    ${monthCellsHtml}
                </div>`;

            } else {
                // LIST VIEW
                periodTitle = `Danh sách lịch hẹn (${filteredApts.length})`;
                filteredApts.sort((a, b) => (a.date + a.time) > (b.date + b.time) ? 1 : -1);

                const tableRowsHtml = filteredApts.length === 0
                    ? `<tr><td colspan="7" style="padding:30px;text-align:center;color:#94a3b8">Không tìm thấy lịch hẹn phù hợp</td></tr>`
                    : filteredApts.map(x => {
                        const cus = cMap[x.customerId];
                        const phone = cus ? cus.phone : '';
                        const isOverdue = (x.date < t && x.status !== 'completed');
                        const isDone = (x.status === 'completed');

                        return `
                        <tr>
                            <td>
                                <strong>${x.customerName}</strong>
                                ${phone ? `<div style="font-size:0.78rem;color:#94a3b8">${phone}</div>` : ''}
                            </td>
                            <td>${dmy(x.date)}</td>
                            <td><strong>${x.time || '09:00'}</strong></td>
                            <td>${x.service || '---'}</td>
                            <td>${x.note || '---'}</td>
                            <td>
                                <span class="status ${isDone ? 'status-blue' : (isOverdue ? 'status-red' : 'status-green')}">
                                    ${isDone ? 'Đã xong' : (isOverdue ? 'Quá hạn' : 'Đã hẹn')}
                                </span>
                            </td>
                            <td>
                                <div style="display:flex;gap:4px">
                                    ${!isDone ? `<button class="btn" style="padding:4px 8px;background:#ecfdf5;color:#059669;font-size:0.78rem" onclick="doneApt(${x.id})" title="Đã hoàn thành"><i class="fas fa-check"></i></button>` : ''}
                                    <button class="btn" style="padding:4px 8px;background:#eff6ff;color:#0284c7;font-size:0.78rem" onclick="sendZaloApt(${x.id})" title="Nhắc Zalo"><i class="fas fa-paper-plane"></i></button>
                                    <button class="btn" style="padding:4px 8px;background:#f1f5f9;color:#475569;font-size:0.78rem" onclick="editApt(${x.id})" title="Sửa"><i class="fas fa-edit"></i></button>
                                    <button class="btn" style="padding:4px 8px;background:#fef2f2;color:#dc2626;font-size:0.78rem" onclick="delApt(${x.id})" title="Xóa"><i class="fas fa-trash"></i></button>
                                </div>
                            </td>
                        </tr>`;
                    }).join('');

                calendarBodyHtml = `
                <div class="card">
                    <div class="card-body" style="padding:0">
                        <table style="width:100%">
                            <thead>
                                <tr>
                                    <th>Khách hàng</th>
                                    <th>Ngày</th>
                                    <th>Giờ</th>
                                    <th>Dịch vụ</th>
                                    <th>Ghi chú</th>
                                    <th>Trạng thái</th>
                                    <th>Thao tác</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${tableRowsHtml}
                            </tbody>
                        </table>
                    </div>
                </div>`;
            }

            // Render complete appointments page HTML
            const pageContainer = document.getElementById('pageContent');
            if (pageContainer) {
                pageContainer.innerHTML = `
    <div class="page active" id="page-appointments">
        <!-- Stats Summary Header -->
        <div class="stats" style="grid-template-columns: repeat(4, 1fr); margin-bottom:16px;">
            <div class="stat">
                <div class="stat-icon" style="background:#eff6ff;color:#2563eb"><i class="fas fa-calendar-day"></i></div>
                <div><div class="stat-num">${todayApts.length}</div><div class="stat-label">Lịch hôm nay</div></div>
            </div>
            <div class="stat">
                <div class="stat-icon" style="background:#ecfdf5;color:#059669"><i class="fas fa-calendar-check"></i></div>
                <div><div class="stat-num" style="color:#059669">${upcomingApts.length}</div><div class="stat-label">Lịch sắp tới</div></div>
            </div>
            <div class="stat">
                <div class="stat-icon" style="background:#fef2f2;color:#dc2626"><i class="fas fa-exclamation-triangle"></i></div>
                <div><div class="stat-num" style="color:#dc2626">${overdueApts.length}</div><div class="stat-label">Lịch quá hạn</div></div>
            </div>
            <div class="stat">
                <div class="stat-icon" style="background:#f0f9ff;color:#0284c7"><i class="fas fa-check-circle"></i></div>
                <div><div class="stat-num">${completedApts.length}</div><div class="stat-label">Đã hoàn thành</div></div>
            </div>
        </div>

        <!-- Toolbar Controls -->
        <div class="calendar-toolbar">
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
                <div class="calendar-btn-group">
                    <button class="btn-mode ${aptViewMode === 'week' ? 'active' : ''}" onclick="setAptViewMode('week')"><i class="fas fa-th-large"></i> Lịch Tuần</button>
                    <button class="btn-mode ${aptViewMode === 'month' ? 'active' : ''}" onclick="setAptViewMode('month')"><i class="fas fa-calendar-alt"></i> Lịch Tháng</button>
                    <button class="btn-mode ${aptViewMode === 'list' ? 'active' : ''}" onclick="setAptViewMode('list')"><i class="fas fa-list"></i> Danh sách</button>
                </div>
                <div style="display:flex;align-items:center;gap:6px">
                    <button class="btn btn-outline" style="padding:6px 12px" onclick="aptNav(-1)"><i class="fas fa-chevron-left"></i></button>
                    <button class="btn btn-outline" style="padding:6px 12px;font-weight:600" onclick="aptNav('today')">Hôm nay</button>
                    <button class="btn btn-outline" style="padding:6px 12px" onclick="aptNav(1)"><i class="fas fa-chevron-right"></i></button>
                </div>
                <h4 style="margin:0;font-size:1.05rem;font-weight:700;color:var(--text-primary)">${periodTitle}</h4>
            </div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                <div class="search-box" style="padding:6px 12px">
                    <i class="fas fa-search"></i>
                    <input type="text" placeholder="Tìm KH, SĐT, DV..." value="${aptSearchQuery}" oninput="aptSearchQuery=this.value;renderAppointments()" style="min-width:140px;font-size:0.85rem">
                </div>
                <button class="btn btn-primary" onclick="addApt()"><i class="fas fa-plus"></i> Thêm lịch hẹn</button>
            </div>
        </div>

        <!-- Main Calendar View -->
        ${calendarBodyHtml}
    </div>`;
            }
        }

        // === DEBT PAGE ===
        function renderDebt() {
            const customers = load('customers');
            const services = load('services');
            const cMap = {};
            customers.forEach(c => cMap[c.id] = c);

            // Build debt data per customer
            const debtData = {};
            services.forEach(s => {
                const debt = Math.max(0, (s.price || 0) - (s.paid || 0));
                if (debt <= 0) return;
                if (!debtData[s.customerId]) {
                    debtData[s.customerId] = {
                        customer: cMap[s.customerId] || { name: 'N/A', phone: '' },
                        services: [],
                        totalDebt: 0,
                        totalPrice: 0,
                        totalPaid: 0
                    };
                }
                debtData[s.customerId].services.push({
                    ...s,
                    debt: debt,
                    remaining: s.totalSessions - s.doneSessions
                });
                debtData[s.customerId].totalDebt += debt;
                debtData[s.customerId].totalPrice += s.price || 0;
                debtData[s.customerId].totalPaid += s.paid || 0;
            });

            let debtList = Object.values(debtData);

            // Update debt count badge
            const debtCountEl = document.getElementById('debtCount');
            if (debtCountEl) debtCountEl.textContent = debtList.length;

            // Overall totals
            const grandTotalDebt = debtList.reduce((s, d) => s + d.totalDebt, 0);
            const grandTotalPrice = debtList.reduce((s, d) => s + d.totalPrice, 0);
            const grandTotalPaid = debtList.reduce((s, d) => s + d.totalPaid, 0);
            const totalDebtServices = debtList.reduce((s, d) => s + d.services.length, 0);

            document.getElementById('pageContent').innerHTML = `
    <div class="page active" id="page-debt">
        <!-- Stats -->
        <div class="stats">
            <div class="stat">
                <div class="stat-icon" style="background:#fef2f2;color:#dc2626"><i class="fas fa-users"></i></div>
                <div><div class="stat-num">${debtList.length}</div><div class="stat-label">Khách còn nợ</div></div>
            </div>
            <div class="stat">
                <div class="stat-icon" style="background:#fef2f2;color:#dc2626"><i class="fas fa-exclamation-triangle"></i></div>
                <div><div class="stat-num" style="color:#dc2626">${fmt(grandTotalDebt)}</div><div class="stat-label">Tổng nợ</div></div>
            </div>
            <div class="stat">
                <div class="stat-icon" style="background:#ecfdf5;color:#059669"><i class="fas fa-money-bill-wave"></i></div>
                <div><div class="stat-num" style="color:#059669">${fmt(grandTotalPaid)}</div><div class="stat-label">Đã thanh toán</div></div>
            </div>
            <div class="stat">
                <div class="stat-icon" style="background:#fffbeb;color:#d97706"><i class="fas fa-concierge-bell"></i></div>
                <div><div class="stat-num">${totalDebtServices}</div><div class="stat-label">DV còn nợ</div></div>
            </div>
        </div>

        <!-- Filter -->
        <div class="card">
            <div class="card-header">
                <h3><i class="fas fa-filter"></i> Bộ lọc</h3>
                <div class="badge" id="debtBadge">${debtList.length} khách nợ</div>
            </div>
            <div class="card-body">
                <div class="filter-grid">
                    <div class="form-group"><label>Tìm kiếm</label><input class="form-control" id="fDebtName" placeholder="Tên, SĐT..." oninput="filterDebt()"></div>
                    <div class="form-group"><label>Sắp xếp</label><select class="form-control" id="fDebtSort" onchange="filterDebt()">
                        <option value="debt-desc">Nợ cao → thấp</option>
                        <option value="debt-asc">Nợ thấp → cao</option>
                        <option value="name">Theo tên A-Z</option>
                    </select></div>
                    <div class="form-group"><label>Trạng thái DV</label><select class="form-control" id="fDebtStatus" onchange="filterDebt()">
                        <option value="">Tất cả</option>
                        <option>Đang làm</option>
                        <option>Hoàn thành</option>
                        <option>Tạm dừng</option>
                    </select></div>
                </div>
            </div>
        </div>

        <!-- Debt List -->
        <div id="debtListContainer">
            ${debtList.length === 0
                ? `<div class="card"><div class="card-body" style="text-align:center;padding:40px;color:#059669">
                    <i class="fas fa-check-circle" style="font-size:2.5rem;display:block;margin-bottom:12px"></i>
                    <div style="font-size:1.1rem;font-weight:700">Không có khách hàng nào còn nợ!</div>
                    <div style="font-size:0.85rem;color:#94a3b8;margin-top:4px">Tất cả dịch vụ đã được thanh toán đầy đủ</div>
                  </div></div>`
                : renderDebtCards(debtList)
            }
        </div>
    </div>`;
        }

        function renderDebtCards(debtList) {
            return debtList.map(d => {
                const c = d.customer;
                const paidPercent = d.totalPrice > 0 ? Math.round((d.totalPaid / d.totalPrice) * 100) : 0;
                return `
            <div class="card">
                <div class="card-header" style="cursor:pointer" onclick="this.nextElementSibling.style.display = this.nextElementSibling.style.display === 'none' ? 'block' : 'none'">
                    <h3 style="display:flex;align-items:center;gap:10px">
                        <div class="av-sm" style="background:#fef2f2;color:#dc2626">${(c.name || '?')[0]}</div>
                        <div>
                            <div>${c.name || 'N/A'}</div>
                            <div style="font-size:0.78rem;color:#94a3b8;font-weight:400">${c.phone || ''}</div>
                        </div>
                    </h3>
                    <div style="text-align:right">
                        <div style="font-size:1.05rem;font-weight:700;color:#dc2626">${fmt(d.totalDebt)}</div>
                        <div style="font-size:0.75rem;color:#94a3b8">${d.services.length} DV còn nợ</div>
                    </div>
                </div>
                <div class="card-body" style="display:none">
                    <!-- Progress bar -->
                    <div style="margin-bottom:14px">
                        <div style="display:flex;justify-content:space-between;font-size:0.82rem;margin-bottom:4px">
                            <span style="color:#059669">Đã TT: ${fmt(d.totalPaid)}</span>
                            <span style="font-weight:600">${paidPercent}%</span>
                        </div>
                        <div style="width:100%;height:8px;background:#f1f5f9;border-radius:4px;overflow:hidden">
                            <div style="width:${paidPercent}%;height:100%;background:linear-gradient(90deg,#059669,#34d399);border-radius:4px;transition:width 0.3s"></div>
                        </div>
                        <div style="display:flex;justify-content:space-between;font-size:0.78rem;color:#94a3b8;margin-top:2px">
                            <span>Tổng giá: ${fmt(d.totalPrice)}</span>
                            <span style="color:#dc2626;font-weight:600">Còn nợ: ${fmt(d.totalDebt)}</span>
                        </div>
                    </div>
                    <!-- Service details -->
                    <table style="font-size:0.85rem">
                        <thead><tr><th>Dịch vụ</th><th>Buổi</th><th>Giá</th><th>Đã TT</th><th>Còn nợ</th><th>TT</th><th>NV</th></tr></thead>
                        <tbody>
                            ${d.services.map(s => `
                                <tr>
                                    <td><strong>${s.name}</strong></td>
                                    <td>${s.doneSessions}/${s.totalSessions}</td>
                                    <td>${fmt(s.price)}</td>
                                    <td style="color:#059669">${fmt(s.paid)}</td>
                                    <td><span class="status status-red" style="font-weight:700">${fmt(s.debt)}</span></td>
                                    <td><span class="status ${s.status === 'Đang làm' ? 'status-green' : s.status === 'Hoàn thành' ? 'status-blue' : 'status-yellow'}">${s.status}</span></td>
                                    <td>${s.staff || '---'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <div style="display:flex;gap:8px;margin-top:12px;justify-content:flex-end">
                        <button class="btn btn-outline" style="padding:4px 12px;font-size:0.82rem" onclick="viewCus(${c.id})">
                            <i class="fas fa-eye"></i> Xem KH
                        </button>
                        <button class="btn" style="padding:4px 12px;font-size:0.82rem;background:#eff6ff;color:#2563eb" onclick="go('services');if(document.getElementById('fSvcName'))document.getElementById('fSvcName').value='${(c.name || '').replace(/'/g, "\\'")}'">
                            <i class="fas fa-concierge-bell"></i> Xem DV
                        </button>
                    </div>
                </div>
            </div>`;
            }).join('');
        }

        function filterDebt() {
            const customers = load('customers');
            const services = load('services');
            const cMap = {};
            customers.forEach(c => cMap[c.id] = c);

            const fName = (document.getElementById('fDebtName') || {}).value || '';
            const fSort = (document.getElementById('fDebtSort') || {}).value || 'debt-desc';
            const fStatus = (document.getElementById('fDebtStatus') || {}).value || '';

            // Build debt data
            const debtData = {};
            services.forEach(s => {
                const debt = Math.max(0, (s.price || 0) - (s.paid || 0));
                if (debt <= 0) return;
                if (fStatus && s.status !== fStatus) return;
                if (!debtData[s.customerId]) {
                    debtData[s.customerId] = {
                        customer: cMap[s.customerId] || { name: 'N/A', phone: '' },
                        services: [],
                        totalDebt: 0,
                        totalPrice: 0,
                        totalPaid: 0
                    };
                }
                debtData[s.customerId].services.push({
                    ...s,
                    debt: debt,
                    remaining: s.totalSessions - s.doneSessions
                });
                debtData[s.customerId].totalDebt += debt;
                debtData[s.customerId].totalPrice += s.price || 0;
                debtData[s.customerId].totalPaid += s.paid || 0;
            });

            let debtList = Object.values(debtData);

            // Filter by name/phone
            if (fName) {
                const q = fName.toLowerCase();
                debtList = debtList.filter(d =>
                    (d.customer.name || '').toLowerCase().includes(q) ||
                    (d.customer.phone || '').includes(q)
                );
            }

            // Sort
            if (fSort === 'debt-desc') {
                debtList.sort((a, b) => b.totalDebt - a.totalDebt);
            } else if (fSort === 'debt-asc') {
                debtList.sort((a, b) => a.totalDebt - b.totalDebt);
            } else if (fSort === 'name') {
                debtList.sort((a, b) => (a.customer.name || '').localeCompare(b.customer.name || '', 'vi'));
            }

            // Update badge
            const badge = document.getElementById('debtBadge');
            if (badge) badge.textContent = debtList.length + ' khách nợ';

            // Update list
            const container = document.getElementById('debtListContainer');
            if (container) {
                container.innerHTML = debtList.length === 0
                    ? `<div class="card"><div class="card-body" style="text-align:center;padding:40px;color:#94a3b8">
                        <i class="fas fa-search" style="font-size:2rem;display:block;margin-bottom:8px"></i>
                        Không tìm thấy kết quả phù hợp
                      </div></div>`
                    : renderDebtCards(debtList);
            }
        }

        function updateDebtCount() {
            const services = load('services');
            const debtCustomers = new Set();
            services.forEach(s => {
                if ((s.price || 0) - (s.paid || 0) > 0) {
                    debtCustomers.add(s.customerId);
                }
            });
            const el = document.getElementById('debtCount');
            if (el) el.textContent = debtCustomers.size;
        }

        // === INIT ===
        dedupData(); // Clean up any existing duplicate data
        renderDashboard();
        updateDebtCount();
        initSupabase();
        autoSnapshotDaily();
        checkBackupReminder();
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); // xin trình duyệt không tự xóa dữ liệu
        document.getElementById('searchPhone').addEventListener('input', e => {
            const q = e.target.value.trim();
            if (q.length >= 2) {
                const c = load('customers').filter(x => x.phone.includes(q) || x.name.toLowerCase().includes(q.toLowerCase()));
                if (c.length > 0) { go('customers'); document.getElementById('fCusName').value = q; renderCustomers(); toast('Tìm thấy ' + c.length + ' KH', ''); }
            }
        });
