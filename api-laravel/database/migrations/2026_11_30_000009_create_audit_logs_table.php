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

        $schema->create('audit_logs', function (Blueprint $table) use ($driver): void {
            $table->uuid('id')->primary();
            $table->uuid('actor_id')->nullable();
            $table->string('action', 100);
            $table->string('resource_type', 100);
            $table->string('resource_id', 100)->nullable();
            PortableSchema::jsonNullable($table, 'changes', $driver);
            PortableSchema::jsonNullable($table, 'metadata', $driver);
            $table->string('ip_address', 45)->nullable();
            $table->string('user_agent', 512)->nullable();
            $table->uuid('request_id')->nullable();
            PortableSchema::timestamp($table, 'created_at', $driver);

            $table->index('action', 'IDX_audit_logs_action');
            $table->index('resource_type', 'IDX_audit_logs_resource_type');
            $table->index('resource_id', 'IDX_audit_logs_resource_id');
            $table->index('request_id', 'IDX_audit_logs_request_id');
            $table->index('created_at', 'IDX_audit_logs_created_at');
            $table->foreign('actor_id', 'FK_audit_logs_actor_id')
                ->references('id')
                ->on('users')
                ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('audit_logs');
    }
};
