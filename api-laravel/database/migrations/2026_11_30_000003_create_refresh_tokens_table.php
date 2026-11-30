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

        $schema->create('refresh_tokens', function (Blueprint $table) use ($driver): void {
            $table->uuid('id')->primary();
            $table->uuid('user_id');
            $table->string('token_hash', 64);
            $table->uuid('family_id');
            PortableSchema::timestamp($table, 'expires_at', $driver);
            PortableSchema::timestamp($table, 'revoked_at', $driver, nullable: true);
            $table->uuid('replaced_by_id')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->string('user_agent', 512)->nullable();
            PortableSchema::timestamp($table, 'created_at', $driver);

            $table->unique('token_hash', 'UQ_refresh_tokens_token_hash');
            $table->index('user_id', 'IDX_refresh_tokens_user_id');
            $table->index('family_id', 'IDX_refresh_tokens_family_id');
            $table->foreign('user_id', 'FK_refresh_tokens_user_id')
                ->references('id')
                ->on('users')
                ->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('refresh_tokens');
    }
};
