import asyncio
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from app import main


class RestoreConcurrency(unittest.IsolatedAsyncioTestCase):
    async def test_second_restore_is_rejected_before_reading_body(self):
        entered = asyncio.Event()
        release = asyncio.Event()

        async def held_restore(request):
            entered.set()
            await release.wait()
            return {"status": "restored"}

        with patch.object(main, "_restore_backup", held_restore):
            first = asyncio.create_task(main.restore_backup(object()))
            await entered.wait()
            try:
                with self.assertRaises(HTTPException) as error:
                    await main.restore_backup(object())
                self.assertEqual(error.exception.status_code, 409)
            finally:
                release.set()
                await first
            self.assertFalse(main.RESTORE_INPUT_LOCK.locked())
