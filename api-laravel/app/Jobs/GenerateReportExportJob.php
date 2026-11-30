<?php

namespace App\Jobs;

use App\Exports\ContractReportExport;
use App\Services\ReportService;
use App\Support\ExportSanitizer;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Maatwebsite\Excel\Excel as ExcelFormat;
use Maatwebsite\Excel\Facades\Excel;

class GenerateReportExportJob implements ShouldQueue
{
    use Queueable;

    private const HEADERS_BY_TYPE = [
        'users_summary' => [
            'ID',
            'Email',
            'First Name',
            'Last Name',
            'Status',
            'Roles',
            'Last Login At',
            'Created At',
        ],
        'audit_logs' => [
            'ID',
            'Action',
            'Resource Type',
            'Resource ID',
            'Actor Email',
            'IP Address',
            'Request ID',
            'Created At',
        ],
    ];

    private const TITLE_BY_TYPE = [
        'users_summary' => 'Users Summary Report',
        'audit_logs' => 'Audit Logs Report',
    ];

    public function __construct(
        public readonly string $exportId,
    ) {}

    public function handle(ReportService $reportService): void
    {
        $spec = $reportService->findExportForProcessing($this->exportId);
        if ($spec === null) {
            return;
        }

        $reportService->markExportProcessing($this->exportId);

        $exportRoot = $reportService->resolveExportRoot();
        $fileName = "report-{$this->exportId}.{$spec['format']}";
        $fullPath = $exportRoot.DIRECTORY_SEPARATOR.$fileName;

        try {
            if (! is_dir($exportRoot)) {
                mkdir($exportRoot, 0775, true);
            }

            $title = self::TITLE_BY_TYPE[$spec['type']] ?? 'Report';
            $headers = self::HEADERS_BY_TYPE[$spec['type']] ?? [];

            if ($spec['format'] === 'pdf') {
                $html = $this->buildEscapedPdfHtml($reportService, $spec['type'], $title, $headers, $spec['filters']);
                Pdf::loadHTML($html)
                    ->setPaper('a4', 'landscape')
                    ->setOption(['isRemoteEnabled' => false, 'isHtml5ParserEnabled' => true])
                    ->save($fullPath);
            } else {
                $export = new ContractReportExport(
                    $reportService,
                    $spec['type'],
                    $title,
                    $headers,
                    $spec['filters'],
                );
                $writerType = $spec['format'] === 'csv' ? ExcelFormat::CSV : ExcelFormat::XLSX;
                $binary = Excel::raw($export, $writerType);
                file_put_contents($fullPath, $binary);
            }

            $reportService->markExportCompleted($this->exportId, $fileName, $fileName);
        } catch (\Throwable $e) {
            @unlink($fullPath);
            Log::error('Report export generation failed', [
                'exportId' => $this->exportId,
                'exception' => $e,
            ]);
            $reportService->markExportFailed($this->exportId, $e->getMessage());
        }
    }

    /**
     * @param  list<string>  $headers
     * @param  array<string, mixed>|null  $filters
     */
    private function buildEscapedPdfHtml(
        ReportService $reportService,
        string $type,
        string $title,
        array $headers,
        ?array $filters,
    ): string {
        $escapedTitle = ExportSanitizer::escapeHtml($title);
        $headerCells = implode('', array_map(
            static fn (string $h): string => '<th>'.ExportSanitizer::escapeHtml($h).'</th>',
            $headers,
        ));

        $bodyRows = '';
        foreach ($reportService->streamRowsForExport($type, $filters) as $batch) {
            foreach ($batch as $row) {
                $cells = implode('', array_map(
                    static fn (mixed $cell): string => '<td>'.ExportSanitizer::escapeHtml($cell).'</td>',
                    $row,
                ));
                $bodyRows .= "<tr>{$cells}</tr>";
            }
        }

        return <<<HTML
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
body { font-family: DejaVu Sans, sans-serif; font-size: 9px; color: #111827; }
h1 { font-size: 14px; margin-bottom: 10px; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
th, td { border: 1px solid #d1d5db; padding: 4px 5px; text-align: left; word-wrap: break-word; }
th { background-color: #f3f4f6; font-weight: bold; }
</style>
</head>
<body>
<h1>{$escapedTitle}</h1>
<table>
<thead><tr>{$headerCells}</tr></thead>
<tbody>{$bodyRows}</tbody>
</table>
</body>
</html>
HTML;
    }
}
