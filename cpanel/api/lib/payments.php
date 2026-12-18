<?php

const STANDARD_DP = 100000;
const MUA_DP = 200000;

function payment_status_value($value, $fallback = 'belum') {
    if (in_array($value, ['pelunasan', 'dp', 'belum'], true)) return $value;
    return $fallback;
}

function empty_ledger_entry() {
    return [
        'dpStatus' => 'belum',
        'dpAmountVerified' => 0,
        'dpPendingAmount' => 0,
        'settlementStatus' => 'belum',
        'lastRejectReason' => '',
        'paymentOverdue' => false,
        'submissions' => [],
    ];
}

function ledger_for(array $map, $bookingId) {
    if (isset($map[$bookingId]) && is_array($map[$bookingId])) {
        return array_merge(empty_ledger_entry(), $map[$bookingId]);
    }
    return empty_ledger_entry();
}

function payment_ledger_map(PDO $pdo) {
    $map = read_kv($pdo, 'payment_ledger', []);
    return is_array($map) ? $map : [];
}

function write_payment_ledger(PDO $pdo, array $map) {
    write_kv($pdo, 'payment_ledger', $map);
}

function push_admin_inbox(PDO $pdo, array $entry) {
    $inbox = read_kv($pdo, 'admin_inbox', []);
    if (!is_array($inbox)) $inbox = [];
    array_unshift($inbox, array_merge([
        'id' => 'in-' . (string) round(microtime(true) * 1000),
        'at' => iso_now(),
    ], $entry));
    write_kv($pdo, 'admin_inbox', array_slice($inbox, 0, 100));
}

function clamp_booking_fee($totalPrice, $includesMua, $requested) {
    $min = $includesMua ? MUA_DP : STANDARD_DP;
    $max = max($min, (int) floor(((int) $totalPrice) * 0.8));
    $raw = is_numeric($requested) ? (float) $requested : $min;
    $stepped = (int) (round($raw / 10000) * 10000);
    return min($max, max($min, $stepped));
}

function dp_accepted(array $ledger) {
    return ($ledger['dpStatus'] ?? '') === 'diterima';
}

function settlement_due($totalPrice, $dpVerified) {
    return max(0, (int) $totalPrice - (int) $dpVerified);
}

function parse_proof_payload(array $body) {
    $name = clean_text(isset($body['proofName']) ? $body['proofName'] : (isset($body['paymentProofName']) ? $body['paymentProofName'] : 'bukti.jpg'), 120);
    $data = (string) (isset($body['proofData']) ? $body['proofData'] : (isset($body['proof']) ? $body['proof'] : ''));
    $mime = clean_text(isset($body['proofMime']) ? $body['proofMime'] : '', 80);
    if (preg_match('/^data:([^;]+);base64,(.+)$/i', $data, $match)) {
        $mime = $mime !== '' ? $mime : $match[1];
        $binary = base64_decode($match[2], true);
    } elseif ($data !== '') {
        $binary = base64_decode($data, true);
    } else {
        throw new ApiException('Bukti pembayaran wajib diunggah.', 400);
    }
    if ($binary === false || strlen($binary) === 0) {
        throw new ApiException('Format bukti tidak dikenali.', 400);
    }
    if (strlen($binary) > 5 * 1024 * 1024) {
        throw new ApiException('Bukti maksimal 5 MB.', 400);
    }
    if ($mime === '') $mime = 'image/jpeg';
    $ok = strpos($mime, 'image/') === 0 || $mime === 'application/pdf';
    if (!$ok) throw new ApiException('Bukti harus JPG, PNG, atau PDF.', 400);
    return ['name' => $name, 'mime' => $mime, 'data' => $data, 'binary' => $binary];
}

function sync_booking_payment_fields(PDO $pdo, array &$state, $bookingId) {
    $booking = find_by_id($state['bookings'], $bookingId);
    if (!$booking) return;
    $map = payment_ledger_map($pdo);
    $ledger = ledger_for($map, $bookingId);
    $paymentStatus = isset($booking['paymentStatus']) ? $booking['paymentStatus'] : 'belum';
    $bookingFee = (int) (isset($booking['bookingFee']) ? $booking['bookingFee'] : 0);
    if (dp_accepted($ledger)) {
        $paymentStatus = $paymentStatus === 'pelunasan' ? 'pelunasan' : 'dp';
        $bookingFee = (int) ($ledger['dpAmountVerified'] ?: $bookingFee);
    } elseif (($ledger['dpStatus'] ?? '') === 'menunggu_verifikasi') {
        $paymentStatus = 'belum';
    } elseif (($ledger['settlementStatus'] ?? '') === 'lunas') {
        $paymentStatus = 'pelunasan';
    }
    foreach ($state['bookings'] as $index => $item) {
        if ($item['id'] === $bookingId) {
            $state['bookings'][$index]['paymentStatus'] = $paymentStatus;
            $state['bookings'][$index]['bookingFee'] = $bookingFee;
            write_booking($pdo, $state['bookings'][$index]);
            break;
        }
    }
}

function submit_dp(PDO $pdo, array &$state, array $booking, array $body) {
    $map = payment_ledger_map($pdo);
    $ledger = ledger_for($map, $booking['id']);
    if (($ledger['dpStatus'] ?? '') === 'diterima') {
        throw new ApiException('DP sudah dikonfirmasi admin. Tidak bisa mengubah nominal.', 403);
    }
    if (($ledger['dpStatus'] ?? '') === 'menunggu_verifikasi') {
        throw new ApiException('Bukti DP masih menunggu verifikasi admin.', 409);
    }
    $selected = find_package($booking['packageId']);
    $includesMua = !empty($booking['includeMua']) || ($selected && $selected['id'] === 'sempurna');
    $amount = clamp_booking_fee($booking['totalPrice'], $includesMua, isset($body['bookingFee']) ? $body['bookingFee'] : null);
    $proof = parse_proof_payload($body);
    $submissionId = 'pay-' . base_convert((string) round(microtime(true) * 1000), 10, 36);
    $submission = [
        'id' => $submissionId,
        'kind' => 'dp',
        'amount' => $amount,
        'fileName' => $proof['name'],
        'mime' => $proof['mime'],
        'storageKey' => 'inline:' . $submissionId,
        'proofData' => $proof['data'],
        'status' => 'menunggu_verifikasi',
        'uploadedAt' => iso_now(),
        'decidedAt' => '',
        'decidedBy' => '',
        'rejectReason' => '',
    ];
    $subs = isset($ledger['submissions']) && is_array($ledger['submissions']) ? $ledger['submissions'] : [];
    $subs[] = $submission;
    $map[$booking['id']] = array_merge($ledger, [
        'dpPendingAmount' => $amount,
        'dpStatus' => 'menunggu_verifikasi',
        'lastRejectReason' => '',
        'submissions' => $subs,
    ]);
    write_payment_ledger($pdo, $map);
    push_admin_inbox($pdo, [
        'type' => 'payment',
        'bookingId' => $booking['id'],
        'name' => $booking['name'],
        'message' => 'Bukti DP ' . $amount . ' menunggu verifikasi.',
        'submissionId' => $submissionId,
    ]);
    sync_booking_payment_fields($pdo, $state, $booking['id']);
}

function review_payment_submission(PDO $pdo, array &$state, $bookingId, $submissionId, $action, $reason, $adminLabel = 'admin') {
    $map = payment_ledger_map($pdo);
    $ledger = ledger_for($map, $bookingId);
    $subs = isset($ledger['submissions']) ? $ledger['submissions'] : [];
    $index = -1;
    foreach ($subs as $i => $item) {
        if ($item['id'] === $submissionId) {
            $index = $i;
            break;
        }
    }
    if ($index < 0) throw new ApiException('Pengajuan pembayaran tidak ditemukan.', 404);
    $submission = $subs[$index];
    if (($submission['status'] ?? '') !== 'menunggu_verifikasi') {
        throw new ApiException('Pengajuan ini sudah diputuskan.', 409);
    }
    $now = iso_now();
    if ($action === 'tolak') {
        $rejectReason = trim((string) $reason);
        if ($rejectReason === '') throw new ApiException('Alasan penolakan wajib diisi.', 400);
        $subs[$index] = array_merge($submission, [
            'status' => 'ditolak',
            'decidedAt' => $now,
            'decidedBy' => $adminLabel,
            'rejectReason' => $rejectReason,
        ]);
        $patch = [
            'submissions' => $subs,
            'lastRejectReason' => $rejectReason,
        ];
        if (($submission['kind'] ?? '') === 'dp') $patch['dpStatus'] = 'ditolak';
        else $patch['settlementStatus'] = 'ditolak';
        $map[$bookingId] = array_merge($ledger, $patch);
        write_payment_ledger($pdo, $map);
        sync_booking_payment_fields($pdo, $state, $bookingId);
        return;
    }
    if ($action === 'terima') {
        $subs[$index] = array_merge($submission, [
            'status' => 'diterima',
            'decidedAt' => $now,
            'decidedBy' => $adminLabel,
            'rejectReason' => '',
        ]);
        $patch = ['submissions' => $subs, 'lastRejectReason' => ''];
        if (($submission['kind'] ?? '') === 'dp') {
            $patch['dpStatus'] = 'diterima';
            $patch['dpAmountVerified'] = (int) $submission['amount'];
            $patch['dpPendingAmount'] = 0;
        } else {
            $patch['settlementStatus'] = 'lunas';
        }
        $map[$bookingId] = array_merge($ledger, $patch);
        write_payment_ledger($pdo, $map);
        sync_booking_payment_fields($pdo, $state, $bookingId);
        return;
    }
    throw new ApiException('Keputusan tidak dikenali.', 400);
}

function client_payment_payload(PDO $pdo, array $booking) {
    $ledger = ledger_for(payment_ledger_map($pdo), $booking['id']);
    $cutoff = '';
    return [
        'booking' => $booking,
        'payment' => [
            'dpAmountVerified' => (int) ($ledger['dpAmountVerified'] ?? 0),
            'dpStatus' => $ledger['dpStatus'] ?? 'belum',
            'settlementStatus' => $ledger['settlementStatus'] ?? 'belum',
            'lastRejectReason' => $ledger['lastRejectReason'] ?? '',
            'paymentOverdue' => !empty($ledger['paymentOverdue']),
            'settlementDue' => settlement_due($booking['totalPrice'], $ledger['dpAmountVerified'] ?? 0),
            'pelunasanDeadline' => $cutoff,
        ],
    ];
}