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

        $schema->create('permissions', function (Blueprint $table) use ($driver): void {
            $table->uuid('id')->primary();
            $table->string('key', 100);
            $table->string('module', 50);
            $table->string('description', 255)->nullable();
            PortableSchema::timestamp($table, 'created_at', $driver);

            $table->unique('key', 'UQ_permissions_key');
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('permissions');
    }
};
