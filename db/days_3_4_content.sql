-- Необязательно. Обновляет только тексты двух игр из исходной выгрузки.
-- Проверьте подписи и фотографии перед запуском. Значения image_url сохраняются.
BEGIN;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.polly_games
      WHERE (day_no=3 AND title='Следствие ведёт Юлик')
         OR (day_no=4 AND title='А мне одно можно?')) <> 2 THEN
    RAISE EXCEPTION 'Заголовки изменились. Проверьте игры 3 и 4 перед обновлением.';
  END IF;
  UPDATE public.polly_games SET
    title='Порядок в холодильнике',
    game_name='Порядок в холодильнике',
    body='Помогите найти пропавшие яблоки и навести порядок в холодильнике, чтобы наши гости не остались без фирменной шарлотки!',
    telegram_text='Как часто вы моете холодильник? А перебираете? На сегодняшней смене я попробую себя в роли холодосо-мойщика.'
  WHERE day_no=3;
  UPDATE public.polly_games SET
    title='Следствие ведёт Юлик',
    game_name='Яблоко от яблони',
    body='Помогите найти пропавшие яблоки для рецепта шарлотки. Я пока проверю, нет ли улик у меня во рту.',
    telegram_text='Сегодня Полина принесла домой целый пакет яблок. Одно из них по дороге из прихожей на кухню бесследно исчезло. Дистанция, между прочим, 4 метра.'
  WHERE day_no=4;
END $$;
SELECT day_no, title, telegram_text, image_url IS NOT NULL AND image_url<>'' AS has_photo
FROM public.polly_games WHERE day_no IN (3,4) ORDER BY day_no;
COMMIT;
