<?php

namespace Tests\Unit;

use App\Support\SearchHelper;
use PHPUnit\Framework\TestCase;

class SearchHelperTest extends TestCase
{
    public function test_escapes_like_wildcards_and_escape_character(): void
    {
        $this->assertSame('100!% ready!_test!!path', SearchHelper::escapeLikePattern('100% ready_test!path'));
        $this->assertSame('%!%admin!_%', SearchHelper::wrapContainsPattern('%admin_'));
    }
}
