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

        $schema->create('clients', function (Blueprint $table) use ($driver): void {
            $table->uuid('id')->primary();
            $table->string('name', 150);
            $table->string('email', 255);
            $table->string('phone', 30)->nullable();
            $table->string('company', 150)->nullable();
            $table->uuid('status_id');
            $table->text('notes')->nullable();
            $table->uuid('created_by')->nullable();
            PortableSchema::timestamp($table, 'created_at', $driver);
            PortableSchema::timestamp($table, 'updated_at', $driver);
            PortableSchema::timestamp($table, 'deleted_at', $driver, nullable: true);

            $table->unique('email', 'UQ_clients_email');
            $table->index('status_id', 'IDX_clients_status_id');
            $table->index('deleted_at', 'IDX_clients_deleted_at');
            $table->foreign('status_id', 'FK_clients_status_id')
                ->references('id')
                ->on('statuses')
                ->restrictOnDelete();
            $table->foreign('created_by', 'FK_clients_created_by')
                ->references('id')
                ->on('users')
                ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('clients');
    }
};
