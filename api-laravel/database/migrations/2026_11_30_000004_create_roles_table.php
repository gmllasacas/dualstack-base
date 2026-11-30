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

        $schema->create('roles', function (Blueprint $table) use ($driver): void {
            $table->uuid('id')->primary();
            $table->string('name', 64);
            $table->string('display_name', 100);
            $table->string('description', 255)->nullable();
            $table->boolean('is_system')->default(false);
            PortableSchema::timestamp($table, 'created_at', $driver);
            PortableSchema::timestamp($table, 'updated_at', $driver);

            $table->unique('name', 'UQ_roles_name');
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('roles');
    }
};
