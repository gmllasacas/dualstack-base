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

        $schema->create('statuses', function (Blueprint $table) use ($driver): void {
            $table->uuid('id')->primary();
            $table->string('entity_type', 50);
            $table->string('code', 40);
            $table->string('label', 100);
            $table->string('description', 255)->nullable();
            $table->integer('sort_order')->default(0);
            $table->boolean('is_default')->default(false);
            PortableSchema::timestamp($table, 'created_at', $driver);
            PortableSchema::timestamp($table, 'updated_at', $driver);

            $table->unique(['entity_type', 'code'], 'UQ_statuses_entity_type_code');
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('statuses');
    }
};
