/**
 * Database Layer - Spa Management System
 * Uses Dexie.js (IndexedDB) for persistent local storage
 */

// ============ Helper Functions (needed by DB layer) ============
function formatCurrency(amount) {
    if (!amount && amount !== 0) return '0₫';
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })
        .format(amount)
        .replace('₫', '₫')
        .replace(/\s/g, '');
}

// ============ Initialize Database ============
// Use unique database name to avoid old schema conflicts
const db = new Dexie('LabonitaDB_v2');

db.version(1).stores({
    customers: '++id, name, phone, gender, createdAt',
    services: '++id, customerId, name, status, startDate, staff',
    history: '++id, timestamp, type, customerId, customerName, action, details, updatedBy',
    appointments: '++id, customerId, customerName, date, time, status',
    settings: '++id, key'
});

// ============ Seed Sample Data ============
const sampleData = {
    customers: [
        {
            name: 'Nguyễn Thị Hương',
            phone: '0912345678',
            dob: '1995-06-15',
            gender: 'Nữ',
            address: '123 Nguyễn Huệ, Quận 1, TP.HCM',
            note: 'Khách hàng VIP, da nhạy cảm',
            createdAt: '2025-12-01'
        },
        {
            name: 'Trần Thị Mai',
            phone: '0909876543',
            dob: '1990-03-22',
            gender: 'Nữ',
            address: '456 Lê Lợi, Quận 3, TP.HCM',
            note: 'Dị ứng tinh dầu bạc hà',
            createdAt: '2026-01-15'
        },
        {
            name: 'Lê Văn An',
            phone: '0933557799',
            dob: '1988-11-08',
            gender: 'Nam',
            address: '789 Võ Văn Tần, Quận 10, TP.HCM',
            note: '',
            createdAt: '2026-02-20'
        },
        {
            name: 'Phạm Thị Thanh',
            phone: '0977886655',
            dob: '2000-09-30',
            gender: 'Nữ',
            address: '321 Hoàng Diệu, Quận 4, TP.HCM',
            note: 'Có bầu 3 tháng, chỉ làm dịch vụ nhẹ',
            createdAt: '2026-03-10'
        },
        {
            name: 'Hoàng Thu Trang',
            phone: '0812345678',
            dob: '1993-12-05',
            gender: 'Nữ',
            address: '654 Hai Bà Trưng, Quận 1, TP.HCM',
            note: 'Khách thân thiết',
            createdAt: '2026-04-01'
        }
    ],
    services: [
        {
            customerId: 1,
            name: 'Massage Body trị liệu',
            totalSessions: 10,
            doneSessions: 7,
            price: 5000000,
            paid: 3500000,
            startDate: '2026-01-10',
            staff: 'Minh Anh',
            status: 'Đang làm',
            note: ''
        },
        {
            customerId: 1,
            name: 'Trị nám da collagen',
            totalSessions: 6,
            doneSessions: 6,
            price: 12000000,
            paid: 12000000,
            startDate: '2025-12-15',
            staff: 'Ngọc Hà',
            status: 'Hoàn thành',
            note: ''
        },
        {
            customerId: 2,
            name: 'Massage mặt nâng cơ',
            totalSessions: 8,
            doneSessions: 5,
            price: 6400000,
            paid: 4000000,
            startDate: '2026-02-01',
            staff: 'Minh Anh',
            status: 'Đang làm',
            note: ''
        },
        {
            customerId: 2,
            name: 'Tắm trắng toàn thân',
            totalSessions: 5,
            doneSessions: 2,
            price: 7500000,
            paid: 3000000,
            startDate: '2026-03-20',
            staff: 'Thu Hà',
            status: 'Đang làm',
            note: 'Đợi review sau 3 buổi'
        },
        {
            customerId: 3,
            name: 'Massage Body đá nóng',
            totalSessions: 6,
            doneSessions: 4,
            price: 3600000,
            paid: 2400000,
            startDate: '2026-03-05',
            staff: 'Minh Anh',
            status: 'Đang làm',
            note: ''
        },
        {
            customerId: 4,
            name: 'Massage bầu nhẹ nhàng',
            totalSessions: 4,
            doneSessions: 1,
            price: 2000000,
            paid: 500000,
            startDate: '2026-04-01',
            staff: 'Thu Hà',
            status: 'Đang làm',
            note: 'Chỉ massage nhẹ, không tinh dầu mạnh'
        },
        {
            customerId: 5,
            name: 'Cắt mí mắt Hàn Quốc',
            totalSessions: 1,
            doneSessions: 0,
            price: 15000000,
            paid: 5000000,
            startDate: '2026-05-01',
            staff: 'Bác sĩ Tuấn',
            status: 'Đang làm',
            note: 'Đã tư vấn, chờ lịch phẫu thuật'
        },
        {
            customerId: 5,
            name: 'Trị mụn chuyên sâu',
            totalSessions: 8,
            doneSessions: 3,
            price: 4800000,
            paid: 1800000,
            startDate: '2026-04-10',
            staff: 'Ngọc Hà',
            status: 'Tạm dừng',
            note: 'Tạm dừng do khách bận việc đột xuất'
        }
    ],
    appointments: [
        {
            customerName: 'Nguyễn Thị Hương',
            customerId: 1,
            date: '2026-05-18',
            time: '09:00',
            service: 'Massage Body trị liệu',
            note: 'Buổi 8',
            status: 'scheduled'
        },
        {
            customerName: 'Trần Thị Mai',
            customerId: 2,
            date: '2026-05-18',
            time: '14:30',
            service: 'Tắm trắng',
            note: '',
            status: 'scheduled'
        },
        {
            customerName: 'Lê Văn An',
            customerId: 3,
            date: '2026-05-19',
            time: '10:00',
            service: 'Massage đá nóng',
            note: 'Buổi 5',
            status: 'scheduled'
        },
        {
            customerName: 'Hoàng Thu Trang',
            customerId: 5,
            date: '2026-05-20',
            time: '15:00',
            service: 'Tư vấn cắt mí',
            note: '',
            status: 'scheduled'
        }
    ]
};

// ============ Database Operations ============

const DB = {
    // ---------- Customers ----------
    async getCustomers() {
        return await db.customers.orderBy('createdAt').reverse().toArray();
    },

    async getCustomer(id) {
        return await db.customers.get(parseInt(id));
    },

    async searchCustomers(query) {
        if (!query.trim()) return await this.getCustomers();
        const q = query.toLowerCase().trim();
        return await db.customers
            .filter(c =>
                c.name.toLowerCase().includes(q) ||
                c.phone.includes(q)
            )
            .toArray();
    },

    async filterCustomers(filters) {
        let results = await db.customers.toArray();

        if (filters.gender) {
            results = results.filter(c => c.gender === filters.gender);
        }

        if (filters.name) {
            const q = filters.name.toLowerCase().trim();
            if (q) {
                results = results.filter(c =>
                    c.name.toLowerCase().includes(q) ||
                    c.phone.includes(q)
                );
            }
        }

        if (filters.sort === 'name') {
            results.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
        } else if (filters.sort === 'oldest') {
            results.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        } else {
            results.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        }

        return results;
    },

    async saveCustomer(customer) {
        const now = new Date().toISOString();
        let id;

        if (customer.id) {
            const existing = await db.customers.get(customer.id);
            const changes = [];

            // Track changes for history
            for (const key of Object.keys(customer)) {
                if (key === 'id' || key === 'createdAt') continue;
                if (existing[key] !== customer[key]) {
                    changes.push({
                        field: key,
                        from: existing[key] || '',
                        to: customer[key] || ''
                    });
                }
            }

            await db.customers.put(customer);
            id = customer.id;

            // Log history
            if (changes.length > 0) {
                const detailText = changes.map(ch =>
                    `${ch.field}: "${ch.from}" → "${ch.to}"`
                ).join('; ');

                await db.history.add({
                    timestamp: now,
                    type: 'update_customer',
                    customerId: id,
                    customerName: customer.name,
                    action: `Cập nhật thông tin khách hàng`,
                    details: detailText,
                    updatedBy: 'Admin'
                });
            }
        } else {
            customer.createdAt = now.split('T')[0];
            id = await db.customers.add(customer);

            await db.history.add({
                timestamp: now,
                type: 'add_customer',
                customerId: id,
                customerName: customer.name,
                action: 'Thêm khách hàng mới',
                details: `Thông tin: ${customer.name} - ${customer.phone}`,
                updatedBy: 'Admin'
            });
        }

        return id;
    },

    async deleteCustomer(id) {
        const customer = await db.customers.get(id);
        if (!customer) throw new Error('Không tìm thấy khách hàng');

        // Delete related services
        const services = await db.services.where('customerId').equals(id).toArray();
        for (const sv of services) {
            await db.services.delete(sv.id);
        }

        // Delete related appointments
        const appointments = await db.appointments.where('customerId').equals(id).toArray();
        for (const apt of appointments) {
            await db.appointments.delete(apt.id);
        }

        await db.customers.delete(id);

        await db.history.add({
            timestamp: new Date().toISOString(),
            type: 'delete_customer',
            customerId: id,
            customerName: customer.name,
            action: 'Xóa khách hàng',
            details: `Đã xóa khách hàng ${customer.name} và toàn bộ dữ liệu liên quan`,
            updatedBy: 'Admin'
        });
    },

    // ---------- Services ----------
    async getServices() {
        const services = await db.services.orderBy('startDate').reverse().toArray();
        const customers = await db.customers.toArray();
        const customerMap = {};
        customers.forEach(c => customerMap[c.id] = c.name);

        return services.map(s => ({
            ...s,
            customerName: customerMap[s.customerId] || 'Không xác định',
            remaining: s.totalSessions - s.doneSessions,
            debt: s.price - s.paid
        }));
    },

    async getServicesByCustomer(customerId) {
        const services = await db.services.where('customerId').equals(parseInt(customerId)).toArray();
        const customer = await db.customers.get(parseInt(customerId));

        return services.map(s => ({
            ...s,
            customerName: customer ? customer.name : 'Không xác định',
            remaining: s.totalSessions - s.doneSessions,
            debt: s.price - s.paid
        }));
    },

    async saveService(service) {
        const now = new Date().toISOString();
        let id;
        const customer = await db.customers.get(parseInt(service.customerId));

        if (service.id) {
            const existing = await db.services.get(service.id);
            const changes = [];

            for (const key of Object.keys(service)) {
                if (key === 'id' || key === 'customerId') continue;
                const from = existing[key] !== undefined ? existing[key] : '';
                const to = service[key] !== undefined ? service[key] : '';
                if (String(from) !== String(to)) {
                    changes.push({
                        field: key,
                        from: from,
                        to: to
                    });
                }
            }

            await db.services.put(service);
            id = service.id;

            if (changes.length > 0) {
                const detailText = changes.map(ch => {
                    const fieldNames = {
                        name: 'Tên dịch vụ',
                        totalSessions: 'Tổng buổi',
                        doneSessions: 'Buổi đã làm',
                        price: 'Giá',
                        paid: 'Đã thanh toán',
                        status: 'Trạng thái',
                        staff: 'Nhân viên',
                        startDate: 'Ngày bắt đầu',
                        note: 'Ghi chú'
                    };
                    return `${fieldNames[ch.field] || ch.field}: "${ch.from}" → "${ch.to}"`;
                }).join('; ');

                await db.history.add({
                    timestamp: now,
                    type: 'update_service',
                    customerId: service.customerId,
                    customerName: customer ? customer.name : 'Không xác định',
                    action: `Cập nhật dịch vụ: ${service.name}`,
                    details: detailText,
                    updatedBy: 'Admin'
                });
            }
        } else {
            service.doneSessions = service.doneSessions || 0;
            service.paid = service.paid || 0;
            id = await db.services.add(service);

            await db.history.add({
                timestamp: now,
                type: 'add_service',
                customerId: service.customerId,
                customerName: customer ? customer.name : 'Không xác định',
                action: `Thêm dịch vụ mới: ${service.name}`,
                details: `Khách hàng: ${customer ? customer.name : 'N/A'}, Tổng buổi: ${service.totalSessions}, Giá: ${formatCurrency(service.price)}`,
                updatedBy: 'Admin'
            });
        }

        return id;
    },

    async deleteService(id) {
        const service = await db.services.get(id);
        if (!service) throw new Error('Không tìm thấy dịch vụ');

        const customer = await db.customers.get(service.customerId);

        await db.services.delete(id);

        await db.history.add({
            timestamp: new Date().toISOString(),
            type: 'delete_service',
            customerId: service.customerId,
            customerName: customer ? customer.name : 'Không xác định',
            action: `Xóa dịch vụ: ${service.name}`,
            details: `Đã xóa dịch vụ ${service.name} của khách hàng ${customer ? customer.name : 'N/A'}`,
            updatedBy: 'Admin'
        });
    },

    async filterServices(filters) {
        let services = await this.getServices();

        if (filters.customerName) {
            const q = filters.customerName.toLowerCase();
            services = services.filter(s =>
                s.customerName && s.customerName.toLowerCase().includes(q)
            );
        }

        if (filters.status) {
            services = services.filter(s => s.status === filters.status);
        }

        return services;
    },

    // ---------- History ----------
    async getHistory(limit = 50) {
        return await db.history
            .orderBy('timestamp')
            .reverse()
            .limit(limit)
            .toArray();
    },

    async clearHistory() {
        await db.history.clear();
    },

    // ---------- Appointments ----------
    async getAppointments() {
        return await db.appointments
            .orderBy('date')
            .toArray();
    },

    async getAppointmentsByDate(date) {
        return await db.appointments
            .where('date')
            .equals(date)
            .toArray();
    },

    async saveAppointment(appointment) {
        if (appointment.id) {
            await db.appointments.put(appointment);
        } else {
            appointment.status = 'scheduled';
            await db.appointments.add(appointment);
        }
        return appointment;
    },

    async deleteAppointment(id) {
        await db.appointments.delete(id);
    },

    async completeAppointment(id) {
        const apt = await db.appointments.get(id);
        if (apt) {
            apt.status = 'completed';
            await db.appointments.put(apt);
        }
    },

    // ---------- Stats & Dashboard ----------
    async getDashboardStats() {
        const customers = await db.customers.toArray();
        const services = await this.getServices();

        const totalCustomers = customers.length;
        const totalRevenue = services.reduce((sum, s) => sum + (s.paid || 0), 0);
        const totalDebt = services.reduce((sum, s) => sum + Math.max(0, (s.debt || 0)), 0);
        const activeServices = services.filter(s => s.status === 'Đang làm').length;

        // Near end services (remaining <= 2 and active)
        const nearEnd = services.filter(s =>
            s.status === 'Đang làm' &&
            s.remaining <= 2 &&
            s.remaining > 0
        );

        // Monthly revenue data for chart (last 6 months)
        const monthlyData = {};
        const months = [];
        for (let i = 5; i >= 0; i--) {
            const d = new Date();
            d.setMonth(d.getMonth() - i);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            months.push(key);
            monthlyData[key] = 0;
        }

        // Estimate monthly revenue from paid amounts (spread across start dates)
        services.forEach(s => {
            if (s.startDate && s.paid > 0) {
                const startMonth = s.startDate.substring(0, 7);
                if (monthlyData[startMonth] !== undefined) {
                    monthlyData[startMonth] += s.paid * 0.3; // approximation
                }
            }
        });

        return {
            totalCustomers,
            totalRevenue,
            totalDebt,
            activeServices,
            nearEnd,
            revenueData: months.map(m => monthlyData[m] || 0),
            revenueLabels: months.map(m => {
                const [y, mo] = m.split('-');
                const monthNames = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12'];
                return `${monthNames[parseInt(mo) - 1]} ${y}`;
            })
        };
    },

    // ---------- Notifications ----------
    async getNotifications() {
        const notifications = [];
        const stats = await this.getDashboardStats();

        // Near end services
        stats.nearEnd.forEach(s => {
            const customer = s.customerName || 'Khách hàng';
            notifications.push({
                type: 'warning',
                title: 'Sắp hết buổi',
                description: `${customer} - ${s.name}: còn ${s.remaining} buổi`,
                time: new Date().toISOString(),
                icon: 'fa-clock'
            });
        });

        // Today's appointments
        const today = new Date().toISOString().split('T')[0];
        const todayAppointments = await this.getAppointmentsByDate(today);
        todayAppointments.forEach(apt => {
            if (apt.status === 'scheduled') {
                notifications.push({
                    type: 'info',
                    title: 'Lịch hẹn hôm nay',
                    description: `${apt.customerName} - ${apt.time}${apt.service ? ` (${apt.service})` : ''}`,
                    time: new Date().toISOString(),
                    icon: 'fa-calendar-day'
                });
            }
        });

        // Customers with debt
        const debtCustomers = stats.totalDebt > 0;
        if (debtCustomers) {
            notifications.push({
                type: 'danger',
                title: 'Khách còn nợ tiền',
                description: `Tổng nợ: ${formatCurrency(stats.totalDebt)}`,
                time: new Date().toISOString(),
                icon: 'fa-exclamation-circle'
            });
        }

        return notifications.sort((a, b) => new Date(b.time) - new Date(a.time));
    },

    // ---------- Seed Data ----------
    async seedData() {
        const seededSetting = await db.settings.where('key').equals('seeded').first();
        if (seededSetting) return; // Already seeded

        // Add customers
        for (const c of sampleData.customers) {
            const id = await db.customers.add(c);
            await db.history.add({
                timestamp: new Date(c.createdAt).toISOString(),
                type: 'add_customer',
                customerId: id,
                customerName: c.name,
                action: 'Thêm khách hàng mới (dữ liệu mẫu)',
                details: `Thông tin: ${c.name} - ${c.phone}`,
                updatedBy: 'Hệ thống'
            });
        }

        // Add services
        for (const s of sampleData.services) {
            await db.services.add(s);
            const customer = sampleData.customers.find(c => c.id === s.customerId);
            await db.history.add({
                timestamp: new Date(s.startDate).toISOString(),
                type: 'add_service',
                customerId: s.customerId,
                customerName: customer ? customer.name : 'N/A',
                action: `Thêm dịch vụ mới (dữ liệu mẫu): ${s.name}`,
                details: `Khách: ${customer ? customer.name : 'N/A'}, ${s.totalSessions} buổi, ${formatCurrency(s.price)}`,
                updatedBy: 'Hệ thống'
            });
        }

        // Add appointments
        for (const a of sampleData.appointments) {
            await db.appointments.add(a);
        }

        // Log seed completion
        await db.settings.add({ key: 'seeded', value: 'true' });
    }
};