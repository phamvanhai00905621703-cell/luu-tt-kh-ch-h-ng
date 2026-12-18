/**
 * Cấu hình Cloud mặc định (tùy chọn).
 * Điền URL và anon key của Supabase để MỌI máy/trình duyệt tự bật đồng bộ,
 * không phải nhập tay trong Cài đặt. Anon key là khóa công khai, nhưng chỉ an toàn
 * khi bảng spa_data đã bật RLS.
 * Để trống nếu chỉ muốn nhập trong Cài đặt như trước.
 */
window.LB_CONFIG = {
    supabaseUrl: '',
    supabaseKey: ''
};
