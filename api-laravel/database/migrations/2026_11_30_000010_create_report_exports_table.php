<?php

use App\Database\PortableSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $schema = Schema::connection($this->getConnection());
        $driver = $schema->getConnection()->getDriverName();

        $schema->create('report_exports', function (Blueprint $table) use ($driver): void {
            $table->uuid('id')->primary();
            $table->string('type', 64);
            $table->string('format', 16);
            PortableSchema::jsonNullable($table, 'filters', $driver);
            $table->uuid('status_id');
            $table->string('file_path', 512)->nullable();
            $table->string('file_name', 255)->nullable();
            $table->text('error_message')->nullable();
            $table->uuid('requested_by');
            PortableSchema::timestamp($table, 'completed_at', $driver, nullable: true);
            PortableSchema::timestamp($table, 'created_at', $driver);
            PortableSchema::timestamp($table, 'updated_at', $driver);

            $table->index('status_id', 'IDX_report_exports_status_id');
            $table->index('requested_by', 'IDX_report_exports_requested_by');
            $table->foreign('status_id', 'FK_report_exports_status_id')
                ->references('id')
                ->on('statuses')
                ->restrictOnDelete();
            $table->foreign('requested_by', 'FK_report_exports_requested_by')
                ->references('id')
                ->on('users')
                ->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('report_exports');
    }
};
