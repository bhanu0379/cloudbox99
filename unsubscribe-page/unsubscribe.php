<?php
/**
 * Unsubscribe handler.
 *
 * Handles two kinds of request:
 *  1. The form on index.html (JSON body: email, reason, details).
 *  2. One-click unsubscribe from Gmail / Yahoo / Apple Mail (RFC 8058). The mail app POSTs
 *     "List-Unsubscribe=One-Click" to the URL in the email's List-Unsubscribe header, so the
 *     address comes from the query string: unsubscribe.php?email=someone@example.com
 *
 * Each request is emailed to UNSUBSCRIBE_NOTIFY_TO and, if the folder is writable,
 * appended to a CSV kept outside the web root.
 */
use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

// Warnings go to the server log, never into the JSON reply (which would make the page show an error).
ini_set('display_errors', '0');

require __DIR__ . '/config.php';
require __DIR__ . '/vendor/autoload.php';

/** Who gets told about each unsubscribe request. */
const UNSUBSCRIBE_NOTIFY_TO = 'haymanty@cb99.in';

/** CSV log of every request, one folder above the web root so it can't be downloaded. */
define('UNSUBSCRIBE_LOG', dirname(__DIR__) . '/unsubscribe-data/unsubscribes.csv');

/** Must match the dropdown in index.html. */
const UNSUBSCRIBE_REASONS = [
    'Your emails are not relevant to me',
    'Your emails are too frequent',
    "I don't remember signing up for this",
    'I no longer want to receive these emails',
    'Others',
];

date_default_timezone_set('Asia/Kolkata');
header('Content-Type: application/json');

function respond(int $status, bool $success, string $message): void
{
    http_response_code($status);
    echo json_encode(['success' => $success, 'message' => $message]);
    exit();
}

/** Stops spreadsheet apps from treating a cell as a formula. */
function csv_safe(string $value): string
{
    return preg_match('/^[=+\-@\t\r]/', $value) ? "'" . $value : $value;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    respond(405, false, 'Method not allowed');
}

$input = json_decode(file_get_contents('php://input'), true);
$source = 'Unsubscribe page';

if (!is_array($input)) {
    $input = $_POST;
    if (($input['List-Unsubscribe'] ?? '') === 'One-Click') {
        $source = 'One-click button in email app';
        $input = [
            'email'  => str_replace(' ', '+', trim((string) ($_GET['email'] ?? ''))), // unencoded '+' arrives as a space
            'reason' => 'Not asked (one-click)',
        ];
    }
}

// Bots fill every field; people never see this one.
if (!empty($input['website'])) {
    respond(200, true, 'You have been unsubscribed.');
}

$email = trim((string) ($input['email'] ?? ''));
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    respond(400, false, 'Please enter a valid email address.');
}

$reason = trim((string) ($input['reason'] ?? ''));
if ($source === 'Unsubscribe page' && !in_array($reason, UNSUBSCRIBE_REASONS, true)) {
    $reason = 'Not given';
}

$details = mb_substr(trim((string) ($input['details'] ?? '')), 0, 1000);
$when = date('d M Y, h:i A') . ' IST';

// Best-effort log; the email below is what the team acts on.
$logDir = dirname(UNSUBSCRIBE_LOG);
if (is_dir($logDir) || @mkdir($logDir, 0750, true)) {
    $isNew = !file_exists(UNSUBSCRIBE_LOG);
    $fh = @fopen(UNSUBSCRIBE_LOG, 'a');
    if ($fh) {
        if ($isNew) {
            fputcsv($fh, ['Date', 'Email', 'Reason', 'Details', 'Source'], ',', '"', '');
        }
        fputcsv($fh, array_map('csv_safe', [$when, $email, $reason, $details, $source]), ',', '"', '');
        fclose($fh);
    }
}

$e = fn(string $s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');

$mail = new PHPMailer(true);

try {
    $mail->isSMTP();
    $mail->Host       = 'smtp.gmail.com';
    $mail->SMTPAuth   = true;
    $mail->Username   = SMTP_USER;
    $mail->Password   = SMTP_PASS;
    $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
    $mail->Port       = 587;
    $mail->Timeout    = 10;
    $mail->CharSet    = 'UTF-8';

    $mail->setFrom(SMTP_USER, 'Cloudbox99 Website');
    $mail->addAddress(UNSUBSCRIBE_NOTIFY_TO);

    $mail->isHTML(true);
    $mail->Subject = "Unsubscribe request – $email";
    $mail->Body = "
        <h3>Unsubscribe request</h3>
        <p>Please remove this address from the Cloudbox99 mailing list.</p>
        <p><strong>Email:</strong> {$e($email)}</p>
        <p><strong>Reason:</strong> {$e($reason)}</p>
        " . ($details !== '' ? "<p><strong>Details:</strong> " . nl2br($e($details)) . "</p>" : '') . "
        <p><strong>Date:</strong> {$e($when)}</p>
        <p><strong>Source:</strong> {$e($source)}</p>
    ";
    $mail->AltBody = "Unsubscribe request\n\nEmail: $email\nReason: $reason\n"
        . ($details !== '' ? "Details: $details\n" : '')
        . "Date: $when\nSource: $source";

    $mail->send();
    respond(200, true, 'You have been unsubscribed.');
} catch (Exception $ex) {
    error_log('Unsubscribe mail failed: ' . $mail->ErrorInfo);
    respond(500, false, 'Something went wrong. Please try again in a few minutes.');
}
