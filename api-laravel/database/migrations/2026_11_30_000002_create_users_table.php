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

        $schema->create('users', function (Blueprint $table) use ($driver): void {
            $table->uuid('id')->primary();
            $table->string('email', 255);
            $table->string('password_hash', 255);
            $table->string('first_name', 100);
            $table->string('last_name', 100);
            $table->uuid('status_id');
            $table->integer('token_version')->default(1);
            PortableSchema::timestamp($table, 'last_login_at', $driver, nullable: true);
            PortableSchema::timestamp($table, 'created_at', $driver);
            PortableSchema::timestamp($table, 'updated_at', $driver);
            PortableSchema::timestamp($table, 'deleted_at', $driver, nullable: true);

            $table->unique('email', 'UQ_users_email');
            $table->index('status_id', 'IDX_users_status_id');
            $table->index('deleted_at', 'IDX_users_deleted_at');
            $table->foreign('status_id', 'FK_users_status_id')
                ->references('id')
                ->on('statuses')
                ->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('users');
    }
};
