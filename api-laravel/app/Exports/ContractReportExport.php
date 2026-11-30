<?php

namespace App\Exports;

use App\Services\ReportService;
use App\Support\ExportSanitizer;
use Generator;
use Maatwebsite\Excel\Concerns\FromGenerator;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithTitle;

class ContractReportExport implements FromGenerator, WithHeadings, WithTitle
{
    /**
     * @param  list<string>  $headings
     * @param  array<string, mixed>|null  $filters
     */
    public function __construct(
        private readonly ReportService $reportService,
        private readonly string $type,
        private readonly string $title,
        private readonly array $headings,
        private readonly ?array $filters,
    ) {}

    public function title(): string
    {
        return substr($this->title, 0, 31) ?: 'Report';
    }

    /**
     * @return list<string>
     */
    public function headings(): array
    {
        return array_map(
            static fn (string $heading): string => ExportSanitizer::sanitizeSpreadsheetCell($heading),
            $this->headings,
        );
    }

    public function generator(): Generator
    {
        foreach ($this->reportService->streamRowsForExport($this->type, $this->filters) as $batch) {
            foreach ($batch as $row) {
                yield array_map(
                    static fn (mixed $cell): string => ExportSanitizer::sanitizeSpreadsheetCell($cell),
                    $row,
                );
            }
        }
    }
}
