/**
 * Application Logic - Spa Management System
 * Handles all UI interactions, rendering, and event handling
 */

// ============ Helper Functions ============
function formatDate(dateStr) {
    if (!dateStr) return '--/--/----';
    const d = new Date(dateStr);
    return d.toLocaleDateString('vi-VN', { day: 2, month: 2, year: 'numeric' });
}

function formatDateTime(dateStr) {
    if (!dateStr) return '--/--/---- --:--';
    const d = new Date(dateStr);
    return d.toLocaleDateString('vi-VN', {
        day: 2, month: 2, year: 'numeric',
        hour: 2, minute: 2
    });
}

function timeAgo(dateStr) {
    if (!dateStr) return '';
    const now = new Date();
    const d = new Date(dateStr);
    const diff = Math.floor((now - d) / 1000);

    if (diff < 60) return 'Vừa xong';
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    if (diff < 604800) return `${Math.floor(diff / 86400)} ngày trước`;
    return formatDate(dateStr);
}

function getStatusClass(status) {
    switch (status) {
        case 'Đang làm': return 'status-active';
        case 'Hoàn thành': return 'status-completed';
        case 'Tạm dừng': return 'status-paused';
        default: return '';
    }
}

function getStatusIcon(status) {
    switch (status) {
        case 'Đang làm': return 'fa-spinner';
        case 'Hoàn thành': return 'fa-check-circle';
        case 'Tạm dừng': return 'fa-pause-circle';
        default: return 'fa-circle';
    }
}

// ============ Toast Notifications ============
function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const icons = {
        success: 'fa-check-circle',
        error: 'fa-times-circle',
        warning: 'fa-exclamation-circle',
        info: 'fa-info-circle'
    };

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
        <i class="fas ${icons[type] || icons.info}"></i>
        <span class="toast-message">${message}</span>
        <button class="toast-close" onclick="this.parentElement.remove()">
            <i class="fas fa-times"></i>
        </button>
    `;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100%)';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// ============ Modal Functions ============
function openModal(id) {
    document.getElementById(id).classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeModal(id) {
    document.getElementById(id).classList.remove('active');
    document.body.style.overflow = '';
}

// Close modal on backdrop click
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-backdrop')) {
        e.target.parentElement.classList.remove('active');
        document.body.style.overflow = '';
    }
});

// ============ Page Navigation ============
function navigateTo(page) {
    // Update sidebar
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.toggle('active', item.dataset.page === page);
    });

    // Update page visibility
    document.querySelectorAll('.page').forEach(p => {
        p.classList.toggle('active', p.id === `page-${page}`);
    });

    // Update title
    const titles = {
        dashboard: { title: 'Tổng quan', subtitle: 'Quản lý spa của bạn' },
        customers: { title: 'Khách hàng', subtitle: 'Quản lý thông tin khách hàng' },
        services: { title: 'Dịch vụ', subtitle: 'Quản lý dịch vụ khách hàng' },
        history: { title: 'Lịch sử', subtitle: 'Lịch sử thay đổi dữ liệu' },
        appointments: { title: 'Lịch hẹn', subtitle: 'Quản lý lịch hẹn khách hàng' }
    };

    const info = titles[page] || titles.dashboard;
    document.getElementById('pageTitle').textContent = info.title;
    document.getElementById('pageSubtitle').textContent = info.subtitle;

    // Refresh data based on page
    switch (page) {
        case 'dashboard': renderDashboard(); break;
        case 'customers': renderCustomers(); break;
        case 'services': renderServices(); break;
        case 'history': renderHistory(); break;
        case 'appointments': renderAppointments(); break;
    }
}

// ============ Dashboard ============
async function renderDashboard() {
    try {
        const stats = await DB.getDashboardStats();
        const notifications = await DB.getNotifications();

        // Update stats
        document.getElementById('statTotalCustomers').textContent = stats.totalCustomers;
        document.getElementById('statTotalRevenue').textContent = formatCurrency(stats.totalRevenue);
        document.getElementById('statTotalDebt').textContent = formatCurrency(stats.totalDebt);
        document.getElementById('statActiveServices').textContent = stats.activeServices;

        // Update notifications
        const notifList = document.getElementById('notificationsList');
        if (notifications.length === 0) {
            notifList.innerHTML = `
                <div class="notification-empty">
                    <i class="fas fa-check-circle"></i>
                    <p>Không có thông báo mới</p>
                </div>
            `;
        } else {
            notifList.innerHTML = notifications.map(n => `
                <div class="notification-item noti-${n.type}">
                    <div class="noti-icon">
                        <i class="fas ${n.icon}"></i>
                    </div>
                    <div class="noti-content">
                        <div class="noti-title">${n.title}</div>
                        <div class="noti-desc">${n.description}</div>
                        <div class="noti-time">${timeAgo(n.time)}</div>
                    </div>
                </div>
            `).join('');
        }

        // Update near end table
        const nearEndBody = document.getElementById('nearEndBody');
        if (stats.nearEnd.length === 0) {
            nearEndBody.innerHTML = `
                <tr>
                    <td colspan="6" class="text-center">
                        <i class="fas fa-check-circle" style="color: var(--success);"></i>
                        Không có khách hàng nào sắp hết buổi
                    </td>
                </tr>
            `;
        } else {
            nearEndBody.innerHTML = stats.nearEnd.map(s => `
                <tr>
                    <td>
                        <div class="customer-name-cell">
                            <div class="customer-avatar-sm">
                                ${s.customerName ? s.customerName.charAt(0).toUpperCase() : '?'}
                            </div>
                            <div>
                                <div class="name">${s.customerName}</div>
                            </div>
                        </div>
                    </td>
                    <td>${s.name}</td>
                    <td><strong>${s.doneSessions}</strong> / ${s.totalSessions}</td>
                    <td><span class="status-badge status-active">${s.remaining} buổi</span></td>
                    <td>${s.staff || '---'}</td>
                    <td>
                        <button class="btn btn-sm btn-outline" onclick="editService(${s.id})">
                            <i class="fas fa-edit"></i> Cập nhật
                        </button>
                    </td>
                </tr>
            `).join('');
        }

        // Update notification dot
        const dot = document.getElementById('notificationDot');
        if (notifications.length > 0) {
            dot.style.display = 'block';
        } else {
            dot.style.display = 'none';
        }

        // Render revenue chart
        renderRevenueChart(stats.revenueLabels, stats.revenueData);

    } catch (error) {
        console.error('Dashboard error:', error);
        showToast('Lỗi khi tải dữ liệu dashboard', 'error');
    }
}

let revenueChart = null;

function renderRevenueChart(labels, data) {
    const ctx = document.getElementById('revenueChart').getContext('2d');

    if (revenueChart) {
        revenueChart.destroy();
    }

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const textColor = isDark ? '#94a3b8' : '#475569';
    const gridColor = isDark ? '#1e293b' : '#e2e8f0';
    const barColor = isDark ? 'rgba(96, 165, 250, 0.7)' : 'rgba(37, 99, 235, 0.7)';
    const barBorder = isDark ? '#60a5fa' : '#2563eb';

    revenueChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Doanh thu (VNĐ)',
                data: data,
                backgroundColor: barColor,
                borderColor: barBorder,
                borderWidth: 2,
                borderRadius: 6,
                barThickness: 40
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: {
                    display: false
                },
                tooltip: {
                    callbacks: {
                        label: function (context) {
                            return formatCurrency(context.raw);
                        }
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    grid: {
                        color: gridColor
                    },
                    ticks: {
                        color: textColor,
                        callback: function (value) {
                            if (value >= 1000000) {
                                return (value / 1000000).toFixed(0) + 'M';
                            } else if (value >= 1000) {
                                return (value / 1000).toFixed(0) + 'K';
                            }
                            return value;
                        }
                    }
                },
                x: {
                    grid: {
                        display: false
                    },
                    ticks: {
                        color: textColor
                    }
                }
            }
        }
    });
}

// ============ Customers ============
async function renderCustomers() {
    try {
        const filters = {
            name: document.getElementById('filterSearch').value,
            gender: document.getElementById('filterGender').value,
            sort: document.getElementById('filterSort').value
        };

        let customers;
        if (filters.name) {
            customers = await DB.filterCustomers(filters);
        } else {
            customers = await DB.filterCustomers(filters);
        }

        // Get services to compute debt
        const services = await DB.getServices();
        const debtMap = {};
        const serviceCountMap = {};
        services.forEach(s => {
            if (!debtMap[s.customerId]) debtMap[s.customerId] = 0;
            if (!serviceCountMap[s.customerId]) serviceCountMap[s.customerId] = 0;
            debtMap[s.customerId] += s.debt || 0;
            serviceCountMap[s.customerId]++;
        });

        const body = document.getElementById('customerBody');
        const countBadge = document.getElementById('customerCountBadge');
        document.getElementById('customerCount').textContent = customers.length;
        countBadge.textContent = `${customers.length} khách hàng`;

        if (customers.length === 0) {
            body.innerHTML = `
                <tr>
                    <td colspan="8" class="text-center">
                        <i class="fas fa-users" style="font-size: 2rem; margin-bottom: 8px; display: block;"></i>
                        Không tìm thấy khách hàng
                    </td>
                </tr>
            `;
            return;
        }

        body.innerHTML = customers.map(c => {
            const debt = debtMap[c.id] || 0;
            const serviceCount = serviceCountMap[c.id] || 0;
            return `
                <tr>
                    <td>
                        <div class="customer-avatar-sm">
                            ${c.name ? c.name.charAt(0).toUpperCase() : '?'}
                        </div>
                    </td>
                    <td>
                        <div class="customer-name-cell">
                            <div>
                                <div class="name">${c.name}</div>
                                <div class="phone">${c.phone}</div>
                            </div>
                        </div>
                    </td>
                    <td>${c.phone}</td>
                    <td>${formatDate(c.dob)}</td>
                    <td>${c.gender || '---'}</td>
                    <td>${serviceCount > 0 ? `<span class="badge">${serviceCount} DV</span>` : '---'}</td>
                    <td>${debt > 0 ? `<span class="status-badge status-debt">${formatCurrency(debt)}</span>` : '---'}</td>
                    <td>
                        <button class="btn-icon-action edit" onclick="editCustomer(${c.id})" title="Sửa">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-icon-action" onclick="viewCustomerServices(${c.id})" title="Dịch vụ">
                            <i class="fas fa-concierge-bell"></i>
                        </button>
                        <button class="btn-icon-action delete" onclick="deleteCustomer(${c.id})" title="Xóa">
                            <i class="fas fa-trash"></i>
                        </button>
                    </td>
                </tr>
            `;
        }).join('');

    } catch (error) {
        console.error('Customers error:', error);
        showToast('Lỗi khi tải danh sách khách hàng', 'error');
    }
}

// ============ Customer CRUD ============
function resetCustomerForm() {
    document.getElementById('customerForm').reset();
    document.getElementById('customerId').value = '';
    document.getElementById('customerModalTitle').textContent = 'Thêm khách hàng mới';
    document.getElementById('saveCustomerBtn').textContent = 'Thêm khách hàng';
    document.getElementById('avatarImg').src = '';
}

async function editCustomer(id) {
    try {
        const customer = await DB.getCustomer(id);
        if (!customer) {
            showToast('Không tìm thấy khách hàng', 'error');
            return;
        }

        document.getElementById('customerId').value = customer.id;
        document.getElementById('customerName').value = customer.name;
        document.getElementById('customerPhone').value = customer.phone;
        document.getElementById('customerDob').value = customer.dob || '';
        document.getElementById('customerGender').value = customer.gender || '';
        document.getElementById('customerAddress').value = customer.address || '';
        document.getElementById('customerNote').value = customer.note || '';
        document.getElementById('customerModalTitle').textContent = 'Sửa thông tin khách hàng';
        document.getElementById('saveCustomerBtn').textContent = 'Cập nhật';

        if (customer.avatar) {
            document.getElementById('avatarImg').src = customer.avatar;
        }

        openModal('customerModal');

        // Init datepicker
        if (document.getElementById('customerDob')._flatpickr) {
            document.getElementById('customerDob')._flatpickr.destroy();
        }
        flatpickr(document.getElementById('customerDob'), {
            locale: 'vn',
            dateFormat: 'Y-m-d',
            maxDate: 'today'
        });

    } catch (error) {
        console.error('Edit customer error:', error);
        showToast('Lỗi khi tải thông tin khách hàng', 'error');
    }
}

async function deleteCustomer(id) {
    if (!confirm('Bạn có chắc muốn xóa khách hàng này? Toàn bộ dữ liệu dịch vụ và lịch hẹn liên quan sẽ bị xóa.')) return;

    try {
        await DB.deleteCustomer(id);
        showToast('Đã xóa khách hàng thành công');
        renderCustomers();
        renderDashboard();
    } catch (error) {
        console.error('Delete customer error:', error);
        showToast('Lỗi khi xóa khách hàng', 'error');
    }
}

async function viewCustomerServices(customerId) {
    try {
        const customer = await DB.getCustomer(customerId);
        if (!customer) {
            showToast('Không tìm thấy khách hàng', 'error');
            return;
        }

        // Navigate to services page and filter
        document.getElementById('serviceFilterCustomer').value = customer.name;
        navigateTo('services');
        renderServices();
    } catch (error) {
        console.error('View services error:', error);
    }
}

// ============ Services ============
async function renderServices() {
    try {
        const filters = {
            customerName: document.getElementById('serviceFilterCustomer').value,
            status: document.getElementById('serviceFilterStatus').value
        };

        const services = await DB.filterServices(filters);
        const body = document.getElementById('serviceBody');

        if (services.length === 0) {
            body.innerHTML = `
                <tr>
                    <td colspan="11" class="text-center">
                        <i class="fas fa-concierge-bell" style="font-size: 2rem; margin-bottom: 8px; display: block;"></i>
                        Không tìm thấy dịch vụ
                    </td>
                </tr>
            `;
            return;
        }

        body.innerHTML = services.map(s => `
            <tr>
                <td>
                    <strong>${s.customerName || 'N/A'}</strong>
                </td>
                <td>${s.name}</td>
                <td><strong>${s.totalSessions}</strong></td>
                <td>${s.doneSessions}</td>
                <td>
                    <span class="status-badge ${getStatusClass(s.status)}">
                        ${s.remaining} buổi
                    </span>
                </td>
                <td>${formatCurrency(s.price)}</td>
                <td>${formatCurrency(s.paid)}</td>
                <td>
                    ${s.debt > 0
                ? `<span class="status-badge status-debt">${formatCurrency(s.debt)}</span>`
                : `<span style="color: var(--success)">${formatCurrency(0)}</span>`
            }
                </td>
                <td>
                    <span class="status-badge ${getStatusClass(s.status)}">
                        <i class="fas ${getStatusIcon(s.status)}"></i> ${s.status}
                    </span>
                </td>
                <td>${s.staff || '---'}</td>
                <td>
                    <button class="btn-icon-action edit" onclick="editService(${s.id})" title="Sửa">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn-icon-action delete" onclick="deleteService(${s.id})" title="Xóa">
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            </tr>
        `).join('');

    } catch (error) {
        console.error('Services error:', error);
        showToast('Lỗi khi tải danh sách dịch vụ', 'error');
    }
}

// ============ Service CRUD ============
async function populateServiceCustomerSelect() {
    const select = document.getElementById('serviceCustomerId');
    const customers = await DB.getCustomers();
    select.innerHTML = `
        <option value="">Chọn khách hàng</option>
        ${customers.map(c =>
        `<option value="${c.id}">${c.name} (${c.phone})</option>`
    ).join('')}
    `;
}

function updateServiceSummary() {
    const total = parseInt(document.getElementById('serviceTotalSessions').value) || 0;
    const done = parseInt(document.getElementById('serviceDoneSessions').value) || 0;
    const price = parseInt(document.getElementById('servicePrice').value) || 0;
    const paid = parseInt(document.getElementById('servicePaid').value) || 0;

    const remaining = Math.max(0, total - done);
    const debt = Math.max(0, price - paid);

    document.getElementById('summaryRemaining').textContent = `${remaining} buổi`;
    document.getElementById('summaryDebt').textContent = formatCurrency(debt);
}

function resetServiceForm() {
    document.getElementById('serviceForm').reset();
    document.getElementById('serviceId').value = '';
    document.getElementById('serviceModalTitle').textContent = 'Thêm dịch vụ mới';
    document.getElementById('saveServiceBtn').textContent = 'Thêm dịch vụ';
    document.getElementById('serviceDoneSessions').value = '0';
    document.getElementById('servicePaid').value = '0';
    updateServiceSummary();
}

async function editService(id) {
    try {
        const services = await DB.getServices();
        const service = services.find(s => s.id === id);
        if (!service) {
            showToast('Không tìm thấy dịch vụ', 'error');
            return;
        }

        await populateServiceCustomerSelect();

        document.getElementById('serviceId').value = service.id;
        document.getElementById('serviceCustomerId').value = service.customerId;
        document.getElementById('serviceName').value = service.name;
        document.getElementById('serviceTotalSessions').value = service.totalSessions;
        document.getElementById('serviceDoneSessions').value = service.doneSessions;
        document.getElementById('servicePrice').value = service.price;
        document.getElementById('servicePaid').value = service.paid;
        document.getElementById('serviceStartDate').value = service.startDate || '';
        document.getElementById('serviceStaff').value = service.staff || '';
        document.getElementById('serviceStatus').value = service.status;
        document.getElementById('serviceNote').value = service.note || '';
        document.getElementById('serviceModalTitle').textContent = 'Sửa dịch vụ';
        document.getElementById('saveServiceBtn').textContent = 'Cập nhật dịch vụ';

        updateServiceSummary();
        openModal('serviceModal');

        // Init datepicker
        if (document.getElementById('serviceStartDate')._flatpickr) {
            document.getElementById('serviceStartDate')._flatpickr.destroy();
        }
        flatpickr(document.getElementById('serviceStartDate'), {
            locale: 'vn',
            dateFormat: 'Y-m-d'
        });

    } catch (error) {
        console.error('Edit service error:', error);
        showToast('Lỗi khi tải thông tin dịch vụ', 'error');
    }
}

async function deleteService(id) {
    if (!confirm('Bạn có chắc muốn xóa dịch vụ này?')) return;

    try {
        await DB.deleteService(id);
        showToast('Đã xóa dịch vụ thành công');
        renderServices();
        renderDashboard();
    } catch (error) {
        console.error('Delete service error:', error);
        showToast('Lỗi khi xóa dịch vụ', 'error');
    }
}

// ============ History ============
async function renderHistory() {
    try {
        const history = await DB.getHistory(100);
        const container = document.getElementById('historyTimeline');

        if (history.length === 0) {
            container.innerHTML = `
                <div class="text-center" style="padding: 40px;">
                    <i class="fas fa-history" style="font-size: 2rem; color: var(--text-muted); margin-bottom: 8px; display: block;"></i>
                    Chưa có lịch sử thay đổi
                </div>
            `;
            return;
        }

        container.innerHTML = history.map(h => {
            const typeIcons = {
                add_customer: 'fa-user-plus',
                update_customer: 'fa-user-edit',
                delete_customer: 'fa-user-minus',
                add_service: 'fa-plus-circle',
                update_service: 'fa-edit',
                delete_service: 'fa-minus-circle'
            };

            const icon = typeIcons[h.type] || 'fa-history';

            return `
                <div class="timeline-item">
                    <div class="timeline-time">
                        <i class="fas ${icon}" style="margin-right: 4px;"></i>
                        ${formatDateTime(h.timestamp)}
                    </div>
                    <div class="timeline-content">
                        <strong>${h.action}</strong>
                        ${h.customerName ? ` - <span style="color: var(--primary-dark);">${h.customerName}</span>` : ''}
                        <br>
                        <small style="color: var(--text-muted);">${h.details || ''}</small>
                        <div style="margin-top: 4px; font-size: 0.8rem; color: var(--text-muted);">
                            <i class="fas fa-user"></i> ${h.updatedBy}
                        </div>
                    </div>
                </div>
            `;
        }).join('');

    } catch (error) {
        console.error('History error:', error);
        showToast('Lỗi khi tải lịch sử', 'error');
    }
}

// ============ Appointments ============
async function renderAppointments() {
    try {
        const appointments = await DB.getAppointments();
        const body = document.getElementById('appointmentBody');

        if (appointments.length === 0) {
            body.innerHTML = `
                <tr>
                    <td colspan="7" class="text-center">
                        <i class="fas fa-calendar" style="font-size: 2rem; margin-bottom: 8px; display: block;"></i>
                        Chưa có lịch hẹn
                    </td>
                </tr>
            `;
            return;
        }

        const today = new Date().toISOString().split('T')[0];

        body.innerHTML = appointments
            .sort((a, b) => {
                if (a.date !== b.date) return a.date.localeCompare(b.date);
                return a.time.localeCompare(b.time);
            })
            .map(a => {
                const isPast = a.date < today && a.status === 'scheduled';
                const isToday = a.date === today;

                let statusText = '';
                let statusClass = '';

                if (a.status === 'completed') {
                    statusText = 'Đã hoàn thành';
                    statusClass = 'status-completed';
                } else if (isPast) {
                    statusText = 'Đã quá hạn';
                    statusClass = 'status-debt';
                } else if (isToday) {
                    statusText = 'Hôm nay';
                    statusClass = 'status-active';
                } else {
                    statusText = 'Sắp tới';
                    statusClass = 'status-active';
                }

                return `
                    <tr>
                        <td><strong>${a.customerName}</strong></td>
                        <td>${formatDate(a.date)}</td>
                        <td>${a.time}</td>
                        <td>${a.service || '---'}</td>
                        <td>${a.note || '---'}</td>
                        <td><span class="status-badge ${statusClass}">${statusText}</span></td>
                        <td>
                            <button class="btn-icon-action" onclick="completeAppointment(${a.id})" title="Hoàn thành">
                                <i class="fas fa-check"></i>
                            </button>
                            <button class="btn-icon-action edit" onclick="editAppointment(${a.id})" title="Sửa">
                                <i class="fas fa-edit"></i>
                            </button>
                            <button class="btn-icon-action delete" onclick="deleteAppointment(${a.id})" title="Xóa">
                                <i class="fas fa-trash"></i>
                            </button>
                        </td>
                    </tr>
                `;
            }).join('');

    } catch (error) {
        console.error('Appointments error:', error);
        showToast('Lỗi khi tải lịch hẹn', 'error');
    }
}

async function populateAppointmentCustomerSelect() {
    const select = document.getElementById('appointmentCustomerId');
    const customers = await DB.getCustomers();
    select.innerHTML = `
        <option value="">Chọn khách hàng</option>
        ${customers.map(c =>
        `<option value="${c.id}">${c.name} (${c.phone})</option>`
    ).join('')}
    `;
}

function resetAppointmentForm() {
    document.getElementById('appointmentForm').reset();
    document.getElementById('appointmentId').value = '';
    document.getElementById('appointmentModalTitle').textContent = 'Thêm lịch hẹn';
    document.getElementById('saveAppointmentBtn').textContent = 'Thêm lịch hẹn';
}

async function editAppointment(id) {
    try {
        const appointments = await DB.getAppointments();
        const apt = appointments.find(a => a.id === id);
        if (!apt) {
            showToast('Không tìm thấy lịch hẹn', 'error');
            return;
        }

        await populateAppointmentCustomerSelect();

        document.getElementById('appointmentId').value = apt.id;
        document.getElementById('appointmentCustomerId').value = apt.customerId;
        document.getElementById('appointmentDate').value = apt.date;
        document.getElementById('appointmentTime').value = apt.time;
        document.getElementById('appointmentService').value = apt.service || '';
        document.getElementById('appointmentNote').value = apt.note || '';
        document.getElementById('appointmentModalTitle').textContent = 'Sửa lịch hẹn';
        document.getElementById('saveAppointmentBtn').textContent = 'Cập nhật';

        openModal('appointmentModal');

        // Init datepicker
        if (document.getElementById('appointmentDate')._flatpickr) {
            document.getElementById('appointmentDate')._flatpickr.destroy();
        }
        flatpickr(document.getElementById('appointmentDate'), {
            locale: 'vn',
            dateFormat: 'Y-m-d',
            minDate: 'today'
        });

    } catch (error) {
        console.error('Edit appointment error:', error);
    }
}

async function completeAppointment(id) {
    try {
        await DB.completeAppointment(id);
        showToast('Đã hoàn thành lịch hẹn');
        renderAppointments();
    } catch (error) {
        console.error('Complete appointment error:', error);
    }
}

async function deleteAppointment(id) {
    if (!confirm('Bạn có chắc muốn xóa lịch hẹn này?')) return;

    try {
        await DB.deleteAppointment(id);
        showToast('Đã xóa lịch hẹn');
        renderAppointments();
    } catch (error) {
        console.error('Delete appointment error:', error);
    }
}

// ============ Export Data ============
async function exportData(format) {
    try {
        const customers = await DB.getCustomers();
        const services = await DB.getServices();
        const appointments = await DB.getAppointments();

        let filename = `spa-data-${new Date().toISOString().split('T')[0]}`;

        if (format === 'json') {
            const data = { customers, services, appointments, exportDate: new Date().toISOString() };
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            downloadBlob(blob, `${filename}.json`);
            showToast('Xuất JSON thành công');

        } else if (format === 'csv') {
            // Customers CSV
            const customerCSV = [
                ['ID', 'Họ tên', 'SĐT', 'Ngày sinh', 'Giới tính', 'Địa chỉ', 'Ghi chú', 'Ngày tạo'],
                ...customers.map(c => [c.id, c.name, c.phone, c.dob, c.gender, c.address, c.note, c.createdAt])
            ].map(row => row.map(cell => `"${(cell || '').toString().replace(/"/g, '""')}"`).join(',')).join('\n');

            const servicesCSV = [
                ['ID', 'Khách hàng ID', 'Tên DV', 'Tổng buổi', 'Đã làm', 'Giá', 'Đã TT', 'Ngày BĐ', 'NV', 'Trạng thái', 'Ghi chú'],
                ...services.map(s => [s.id, s.customerId, s.name, s.totalSessions, s.doneSessions, s.price, s.paid, s.startDate, s.staff, s.status, s.note])
            ].map(row => row.map(cell => `"${(cell || '').toString().replace(/"/g, '""')}"`).join(',')).join('\n');

            // Save individual CSVs
            downloadBlob(new Blob(['\ufeff' + customerCSV], { type: 'text/csv;charset=utf-8' }), `${filename}-khach-hang.csv`);
            setTimeout(() => {
                downloadBlob(new Blob(['\ufeff' + servicesCSV], { type: 'text/csv;charset=utf-8' }), `${filename}-dich-vu.csv`);
            }, 500);
            showToast('Xuất CSV thành công');

        } else if (format === 'excel') {
            const wb = XLSX.utils.book_new();

            const customerData = customers.map(c => ({
                'ID': c.id,
                'Họ tên': c.name,
                'SĐT': c.phone,
                'Ngày sinh': c.dob || '',
                'Giới tính': c.gender || '',
                'Địa chỉ': c.address || '',
                'Ghi chú': c.note || '',
                'Ngày tạo': c.createdAt
            }));

            const serviceData = services.map(s => ({
                'ID': s.id,
                'Khách hàng': s.customerName,
                'Dịch vụ': s.name,
                'Tổng buổi': s.totalSessions,
                'Đã làm': s.doneSessions,
                'Còn lại': s.remaining,
                'Giá': s.price,
                'Đã thanh toán': s.paid,
                'Còn thiếu': s.debt,
                'Nhân viên': s.staff || '',
                'Trạng thái': s.status,
                'Ngày BĐ': s.startDate || ''
            }));

            const appointmentData = appointments.map(a => ({
                'ID': a.id,
                'Khách hàng': a.customerName,
                'Ngày hẹn': a.date,
                'Giờ': a.time,
                'Dịch vụ': a.service || '',
                'Ghi chú': a.note || '',
                'Trạng thái': a.status
            }));

            const ws1 = XLSX.utils.json_to_sheet(customerData);
            const ws2 = XLSX.utils.json_to_sheet(serviceData);
            const ws3 = XLSX.utils.json_to_sheet(appointmentData);

            XLSX.utils.book_append_sheet(wb, ws1, 'Khách hàng');
            XLSX.utils.book_append_sheet(wb, ws2, 'Dịch vụ');
            XLSX.utils.book_append_sheet(wb, ws3, 'Lịch hẹn');

            XLSX.writeFile(wb, `${filename}.xlsx`);
            showToast('Xuất Excel thành công');
        }

        closeModal('exportModal');

    } catch (error) {
        console.error('Export error:', error);
        showToast('Lỗi khi xuất dữ liệu', 'error');
    }
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// ============ Event Listeners ============
document.addEventListener('DOMContentLoaded', async () => {
    try {
        // Seed data
        await DB.seedData();

        // Init flatpickr for datepickers
        const datepickers = document.querySelectorAll('.datepicker');
        datepickers.forEach(el => {
            if (el.id !== 'customerDob' && el.id !== 'serviceStartDate' && el.id !== 'appointmentDate') {
                try {
                    flatpickr(el, {
                        locale: 'vn',
                        dateFormat: 'Y-m-d'
                    });
                } catch (e) { }
            }
        });

        // Load dashboard
        await renderDashboard();

        // Init global search
        const searchInput = document.getElementById('searchInput');
        let searchTimeout;
        searchInput.addEventListener('input', () => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(async () => {
                const q = searchInput.value.trim();
                if (q.length >= 2) {
                    const customers = await DB.searchCustomers(q);
                    if (customers.length > 0) {
                        // Navigate to customers and show results
                        navigateTo('customers');
                        document.getElementById('filterSearch').value = q;
                        renderCustomers();
                        showToast(`Tìm thấy ${customers.length} khách hàng`, 'info');
                    }
                }
            }, 500);
        });

        // Theme switch
        document.getElementById('themeSwitch').addEventListener('change', (e) => {
            const theme = e.target.checked ? 'dark' : 'light';
            document.documentElement.setAttribute('data-theme', theme);
            localStorage.setItem('spa-theme', theme);

            // Re-render chart with new colors
            if (document.getElementById('page-dashboard').classList.contains('active')) {
                renderDashboard();
            }
        });

        // Load saved theme
        const savedTheme = localStorage.getItem('spa-theme');
        if (savedTheme === 'dark') {
            document.documentElement.setAttribute('data-theme', 'dark');
            document.getElementById('themeSwitch').checked = true;
        }

        // Sidebar navigation
        document.querySelectorAll('.nav-link').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                const page = link.closest('.nav-item').dataset.page;
                navigateTo(page);

                // Close sidebar on mobile
                if (window.innerWidth <= 768) {
                    document.getElementById('sidebar').classList.remove('open');
                }
            });
        });

        // Sidebar toggle on mobile
        document.getElementById('sidebarToggle').addEventListener('click', () => {
            document.getElementById('sidebar').classList.toggle('open');
        });

        // Add customer button
        document.getElementById('addCustomerBtn').addEventListener('click', () => {
            resetCustomerForm();
            openModal('customerModal');

            if (document.getElementById('customerDob')._flatpickr) {
                document.getElementById('customerDob')._flatpickr.destroy();
            }
            flatpickr(document.getElementById('customerDob'), {
                locale: 'vn',
                dateFormat: 'Y-m-d',
                maxDate: 'today'
            });
        });

        // Save customer
        document.getElementById('saveCustomerBtn').addEventListener('click', async () => {
            const form = document.getElementById('customerForm');
            if (!form.checkValidity()) {
                form.reportValidity();
                return;
            }

            const customer = {
                id: document.getElementById('customerId').value || null,
                name: document.getElementById('customerName').value,
                phone: document.getElementById('customerPhone').value,
                dob: document.getElementById('customerDob').value || '',
                gender: document.getElementById('customerGender').value || '',
                address: document.getElementById('customerAddress').value || '',
                note: document.getElementById('customerNote').value || ''
            };

            if (customer.id) customer.id = parseInt(customer.id);
            else delete customer.id;

            try {
                await DB.saveCustomer(customer);
                showToast(customer.id ? 'Đã cập nhật thông tin khách hàng' : 'Đã thêm khách hàng mới');
                closeModal('customerModal');
                renderCustomers();
                renderDashboard();
            } catch (error) {
                console.error('Save customer error:', error);
                showToast('Lỗi khi lưu khách hàng', 'error');
            }
        });

        // Customer avatar preview
        document.getElementById('customerAvatar').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    document.getElementById('avatarImg').src = ev.target.result;
                };
                reader.readAsDataURL(file);
            }
        });

        // Add service button
        document.getElementById('addServiceBtn').addEventListener('click', async () => {
            resetServiceForm();
            await populateServiceCustomerSelect();

            if (document.getElementById('serviceStartDate')._flatpickr) {
                document.getElementById('serviceStartDate')._flatpickr.destroy();
            }
            flatpickr(document.getElementById('serviceStartDate'), {
                locale: 'vn',
                dateFormat: 'Y-m-d'
            });

            openModal('serviceModal');
        });

        // Service form live summary updates
        ['serviceTotalSessions', 'serviceDoneSessions', 'servicePrice', 'servicePaid'].forEach(id => {
            document.getElementById(id).addEventListener('input', updateServiceSummary);
        });

        // Save service
        document.getElementById('saveServiceBtn').addEventListener('click', async () => {
            const form = document.getElementById('serviceForm');
            if (!form.checkValidity()) {
                form.reportValidity();
                return;
            }

            const service = {
                id: document.getElementById('serviceId').value || null,
                customerId: parseInt(document.getElementById('serviceCustomerId').value),
                name: document.getElementById('serviceName').value,
                totalSessions: parseInt(document.getElementById('serviceTotalSessions').value) || 1,
                doneSessions: parseInt(document.getElementById('serviceDoneSessions').value) || 0,
                price: parseInt(document.getElementById('servicePrice').value) || 0,
                paid: parseInt(document.getElementById('servicePaid').value) || 0,
                startDate: document.getElementById('serviceStartDate').value || '',
                staff: document.getElementById('serviceStaff').value || '',
                status: document.getElementById('serviceStatus').value || 'Đang làm',
                note: document.getElementById('serviceNote').value || ''
            };

            if (service.id) service.id = parseInt(service.id);
            else delete service.id;

            try {
                await DB.saveService(service);
                showToast(service.id ? 'Đã cập nhật dịch vụ' : 'Đã thêm dịch vụ mới');
                closeModal('serviceModal');
                renderServices();
                renderDashboard();
            } catch (error) {
                console.error('Save service error:', error);
                showToast('Lỗi khi lưu dịch vụ', 'error');
            }
        });

        // Add appointment button
        document.getElementById('addAppointmentBtn').addEventListener('click', async () => {
            resetAppointmentForm();
            await populateAppointmentCustomerSelect();

            if (document.getElementById('appointmentDate')._flatpickr) {
                document.getElementById('appointmentDate')._flatpickr.destroy();
            }
            flatpickr(document.getElementById('appointmentDate'), {
                locale: 'vn',
                dateFormat: 'Y-m-d',
                minDate: 'today'
            });

            openModal('appointmentModal');
        });

        // Save appointment
        document.getElementById('saveAppointmentBtn').addEventListener('click', async () => {
            const form = document.getElementById('appointmentForm');
            if (!form.checkValidity()) {
                form.reportValidity();
                return;
            }

            const customerId = parseInt(document.getElementById('appointmentCustomerId').value);
            const customers = await DB.getCustomers();
            const customer = customers.find(c => c.id === customerId);

            const appointment = {
                id: document.getElementById('appointmentId').value || null,
                customerId: customerId,
                customerName: customer ? customer.name : 'N/A',
                date: document.getElementById('appointmentDate').value,
                time: document.getElementById('appointmentTime').value,
                service: document.getElementById('appointmentService').value || '',
                note: document.getElementById('appointmentNote').value || ''
            };

            if (appointment.id) appointment.id = parseInt(appointment.id);
            else delete appointment.id;

            try {
                await DB.saveAppointment(appointment);
                showToast(appointment.id ? 'Đã cập nhật lịch hẹn' : 'Đã thêm lịch hẹn mới');
                closeModal('appointmentModal');
                renderAppointments();
                renderDashboard();
            } catch (error) {
                console.error('Save appointment error:', error);
                showToast('Lỗi khi lưu lịch hẹn', 'error');
            }
        });

        // Export button
        document.getElementById('exportBtn').addEventListener('click', () => {
            openModal('exportModal');
        });

        // Clear history
        document.getElementById('clearHistoryBtn').addEventListener('click', async () => {
            if (!confirm('Bạn có chắc muốn xóa toàn bộ lịch sử?')) return;
            try {
                await DB.clearHistory();
                showToast('Đã xóa lịch sử');
                renderHistory();
            } catch (error) {
                showToast('Lỗi khi xóa lịch sử', 'error');
            }
        });

        // Filter events
        document.querySelectorAll('#filterSearch, #filterGender, #filterSort').forEach(el => {
            el.addEventListener('change', renderCustomers);
            el.addEventListener('input', renderCustomers);
        });

        document.querySelectorAll('#serviceFilterCustomer, #serviceFilterStatus').forEach(el => {
            el.addEventListener('change', renderServices);
            el.addEventListener('input', renderServices);
        });

        console.log('Labonita Beauty System initialized successfully!');

    } catch (error) {
        console.error('Initialization error:', error);
        showToast('Lỗi khởi tạo hệ thống: ' + error.message, 'error');
    }
});
