<?php

namespace Tests\Unit;

use App\Services\AuditService;
use App\Support\ExportSanitizer;
use PHPUnit\Framework\TestCase;

class AuditRedactionTest extends TestCase
{
    public function test_recursively_redacts_sensitive_audit_keys(): void
    {
        $input = [
            'user' => [
                'email' => 'alice@example.com',
                'password' => 'PlainSecret123!',
                'passwordHash' => '$2y$12$hash',
                'tokens' => [
                    ['accessToken' => 'jwt-1', 'refreshToken' => 'ref-1', 'id' => 't1'],
                ],
            ],
            'currentPassword' => 'OldPass123!',
            'newPassword' => 'NewPass123!',
            'secret' => 'api-key',
        ];

        $redacted = AuditService::redactValue($input);

        $this->assertSame('alice@example.com', $redacted['user']['email']);
        $this->assertSame('[REDACTED]', $redacted['user']['password']);
        $this->assertSame('[REDACTED]', $redacted['user']['passwordHash']);
        $this->assertSame('[REDACTED]', $redacted['user']['tokens'][0]['accessToken']);
        $this->assertSame('[REDACTED]', $redacted['user']['tokens'][0]['refreshToken']);
        $this->assertSame('t1', $redacted['user']['tokens'][0]['id']);
        $this->assertSame('[REDACTED]', $redacted['currentPassword']);
        $this->assertSame('[REDACTED]', $redacted['newPassword']);
        $this->assertSame('[REDACTED]', $redacted['secret']);
    }

    public function test_sanitizes_csv_formula_prefixes_and_pdf_html(): void
    {
        $this->assertSame("'=CMD()", ExportSanitizer::sanitizeSpreadsheetCell('=CMD()'));
        $this->assertSame("'+1+1", ExportSanitizer::sanitizeSpreadsheetCell('+1+1'));
        $this->assertSame("'-2+3", ExportSanitizer::sanitizeSpreadsheetCell('-2+3'));
        $this->assertSame("'@SUM(A1)", ExportSanitizer::sanitizeSpreadsheetCell('@SUM(A1)'));
        $this->assertSame("'\tcmd", ExportSanitizer::sanitizeSpreadsheetCell("\tcmd"));
        $this->assertSame("'\rcmd", ExportSanitizer::sanitizeSpreadsheetCell("\rcmd"));
        $this->assertSame('safe-value', ExportSanitizer::sanitizeSpreadsheetCell('safe-value'));

        $this->assertSame(
            '&lt;script&gt;alert(1)&lt;/script&gt;',
            ExportSanitizer::escapeHtml('<script>alert(1)</script>'),
        );
    }
}
