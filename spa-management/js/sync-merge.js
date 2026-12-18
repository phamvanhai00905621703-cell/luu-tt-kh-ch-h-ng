/**
 * Gộp dữ liệu giữa máy và Cloud theo từng bản ghi (không ghi đè cả danh sách).
 *
 * - Mỗi bản ghi có `_u` (thời điểm sửa lần cuối, ISO string).
 * - Bản ghi bị xóa để lại "bia mộ" (tomb): { [id]: thời điểm xóa }.
 * - Gộp: lấy hợp của hai bên; cùng id thì bản có `_u` mới hơn thắng;
 *   bia mộ mới hơn `_u` thì bản ghi bị xóa.
 * Hàm thuần, không đụng localStorage/mạng, để test được bằng Node.
 */
(function (root) {
    var TOMB_KEEP_MS = 180 * 24 * 3600 * 1000;

    function idOf(item) {
        return String(item && item.id);
    }

    function strip(item) {
        var c = {};
        for (var k in item) if (k !== '_u') c[k] = item[k];
        return JSON.stringify(c);
    }

    // Gắn `_u` cho bản ghi mới/đã sửa, ghi bia mộ cho bản ghi bị xóa.
    function stamp(prevArr, nextArr, tomb, now) {
        prevArr = Array.isArray(prevArr) ? prevArr : [];
        nextArr = Array.isArray(nextArr) ? nextArr : [];
        var newTomb = {};
        for (var t in (tomb || {})) newTomb[t] = tomb[t];

        var prevMap = {};
        prevArr.forEach(function (p) { if (p && p.id !== undefined) prevMap[idOf(p)] = p; });

        var nextIds = {};
        var out = nextArr.map(function (item) {
            if (!item || item.id === undefined || item.id === null) return item;
            var id = idOf(item);
            nextIds[id] = true;
            var prev = prevMap[id];
            var copy = {};
            for (var k in item) copy[k] = item[k];
            if (!prev || strip(prev) !== strip(item)) {
                copy._u = now;
            } else {
                copy._u = prev._u || item._u || '';
                if (!copy._u) delete copy._u;
            }
            delete newTomb[id];
            return copy;
        });

        Object.keys(prevMap).forEach(function (id) {
            if (!nextIds[id]) newTomb[id] = now;
        });
        return { arr: out, tomb: pruneTomb(newTomb, now) };
    }

    function pruneTomb(tomb, now) {
        var limit = new Date(now).getTime() - TOMB_KEEP_MS;
        var out = {};
        Object.keys(tomb || {}).forEach(function (id) {
            var ts = new Date(tomb[id]).getTime();
            if (isNaN(ts) || ts >= limit) out[id] = tomb[id];
        });
        return out;
    }

    // Gộp hai phía. Khi bằng thời gian (hoặc cả hai chưa có `_u`) thì lấy bản của `a`.
    function merge(a, aTomb, b, bTomb, now) {
        a = Array.isArray(a) ? a : [];
        b = Array.isArray(b) ? b : [];
        var tomb = {};
        [aTomb || {}, bTomb || {}].forEach(function (tm) {
            Object.keys(tm).forEach(function (id) {
                if (!tomb[id] || tm[id] > tomb[id]) tomb[id] = tm[id];
            });
        });

        var map = {};
        var order = [];
        function put(item, preferExisting) {
            if (!item || item.id === undefined || item.id === null) {
                order.push({ raw: item });
                return;
            }
            var id = idOf(item);
            var cur = map[id];
            if (!cur) { map[id] = item; order.push({ id: id }); return; }
            var cu = cur._u || '', iu = item._u || '';
            if (iu > cu || (iu === cu && !preferExisting)) map[id] = item;
        }
        a.forEach(function (x) { put(x, true); });
        b.forEach(function (x) { put(x, true); });

        var out = [];
        order.forEach(function (o) {
            if (o.raw !== undefined) { out.push(o.raw); return; }
            var item = map[o.id];
            var tu = tomb[o.id];
            if (tu && tu > (item._u || '')) return; // đã bị xóa
            out.push(item);
        });
        return { arr: out, tomb: pruneTomb(tomb, now || new Date().toISOString()) };
    }

    function sameState(arr1, tomb1, arr2, tomb2) {
        return JSON.stringify(sortById(arr1)) === JSON.stringify(sortById(arr2)) &&
            JSON.stringify(sortKeys(tomb1)) === JSON.stringify(sortKeys(tomb2));
    }
    function sortById(arr) {
        return (Array.isArray(arr) ? arr : []).slice().sort(function (x, y) {
            var a = idOf(x), b = idOf(y);
            return a < b ? -1 : a > b ? 1 : 0;
        });
    }
    function sortKeys(o) {
        var r = {};
        Object.keys(o || {}).sort().forEach(function (k) { r[k] = o[k]; });
        return r;
    }

    // Id không trùng giữa các máy: dựa trên thời gian, luôn lớn hơn id hiện có.
    function nextId(arr, nowMs) {
        var max = 0;
        (Array.isArray(arr) ? arr : []).forEach(function (x) {
            var n = parseInt(x && x.id, 10);
            if (n > max) max = n;
        });
        return Math.max(max + 1, nowMs);
    }

    var api = { stamp: stamp, merge: merge, sameState: sameState, nextId: nextId };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.SyncMerge = api;
})(typeof window !== 'undefined' ? window : globalThis);
