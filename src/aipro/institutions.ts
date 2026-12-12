export type Institution = {
  readonly host: string;
  readonly name: string;
  readonly botId: string;
};

export const institutions: readonly Institution[] = [
  { host: 'ansan.han.kr', name: '안산시청', botId: 'ce841bbe-a941-43be-a837-30cd0fa69a8a' },
  {
    host: 'anseong.han.kr',
    name: '안성시 바우덕이 AI',
    botId: 'd7b17fb2-3f3c-4533-b6d3-f8c072e55b19',
  },
  { host: 'bucheon.han.kr', name: '부천시청', botId: '77074af9-5ede-4f12-8581-8f1390ca47c2' },
  { host: 'chuncheon.han.kr', name: '춘천시청', botId: '09a1cd35-6079-4474-99dc-be559af9190c' },
  { host: 'council.han.kr', name: 'council', botId: '2bd111f0-a887-4c9c-9fe6-54e52afc7438' },
  { host: 'ddm.han.kr', name: '동대문구청', botId: '52267378-a145-48e2-9090-413ee708be87' },
  { host: 'ddp.han.kr', name: 'DDP', botId: '86b19849-1a72-41d2-ab10-00f642775e75' },
  { host: 'dobong.han.kr', name: '도봉구', botId: 'dee7ad56-4b73-4a51-875b-18fb7c4ad385' },
  { host: 'dongjak.han.kr', name: '동작구청', botId: 'f1b99e06-e65c-4aec-b467-c0017691f2dc' },
  { host: 'forest.han.kr', name: 'forest', botId: 'b410a95e-bd5e-4ff0-93e4-b219c7254a1e' },
  { host: 'fsc.han.kr', name: '금융위원회', botId: '11a9ccee-14c2-44db-bbbf-6a843334b65b' },
  { host: 'gangdong.han.kr', name: '강동구청', botId: '84b4d50f-cbac-459c-b6a2-cc188f56ac29' },
  { host: 'gangnamingang.han.kr', name: '강남인강', botId: '7d517346-31b4-4b56-b1c3-434e74aaa135' },
  { host: 'gb.han.kr', name: '주민케어', botId: '2dafc9b2-67fc-4319-bcdc-095b661248f0' },
  { host: 'gg.han.kr', name: '경기도', botId: '41ce7152-01c0-40ef-beed-e6f76524487c' },
  { host: 'ggc.han.kr', name: '경기도의회', botId: '6ff44e64-88ee-48f8-adcb-60fd5f89ff04' },
  { host: 'goyang.han.kr', name: '고양시청', botId: '690a8b49-fc9b-4202-ba78-6751f239fe8d' },
  { host: 'guro.han.kr', name: '구로구청', botId: '6cea2318-11e5-4bec-8da0-78a0a67c7141' },
  { host: 'gwanghwamun.han.kr', name: '광화문광장', botId: '72e869df-7dbd-4eca-b372-31bd9a6a980a' },
  { host: 'gwangjin.han.kr', name: '광진구청', botId: 'f0c88f86-b621-41c1-b8cc-63f0d6ec56a7' },
  { host: 'gyeonggi.han.kr', name: '경기도', botId: '1956622b-0960-4224-be44-167613a08dba' },
  { host: 'gyeongju.han.kr', name: '경주시청', botId: '3f4fe98d-d2bc-40ee-bcd8-148272cffb31' },
  { host: 'hanam.han.kr', name: '하남시청', botId: '327b195a-6f9f-4462-9a94-b96499e375cc' },
  {
    host: 'happysd.han.kr',
    name: '성동구도시관리공단',
    botId: '23b13c60-36b3-435f-b275-90f164058f44',
  },
  { host: 'hscity.han.kr', name: '화성시청', botId: 'bdf8e305-99e3-42fc-850b-eaf2a100edcc' },
  { host: 'jongno.han.kr', name: '종로구', botId: 'e1013e26-1acb-4725-bb00-cc55ba45f468' },
  { host: 'junggu.han.kr', name: '중구청', botId: 'b5bd23ef-73bd-4a02-8b51-c4f6d0aa0a2d' },
  { host: 'jungnang.han.kr', name: '중랑구청', botId: 'b13d13c9-a2de-4955-9f11-3e4daabfbfc4' },
  { host: 'kodit.han.kr', name: 'kodit', botId: 'a3eef6b5-b253-47bb-819a-387e01569317' },
  { host: 'mapo.han.kr', name: '마포구청', botId: '8f42b49b-d11d-4657-9750-ba70df00f24e' },
  { host: 'miryang.han.kr', name: '밀양시청', botId: 'de655bfd-4f8c-4145-be42-d17ad6c18da0' },
  { host: 'mofa.han.kr', name: '외교부', botId: '9cdbe411-5ded-48ec-9d23-72b61b63fa12' },
  { host: 'mois.han.kr', name: '행정안전부', botId: 'c1075939-bcb5-407b-868b-b33c842e4b6a' },
  { host: 'mokpo.han.kr', name: '목포시청', botId: 'bb7c0556-81a2-4651-b443-b42c2e86244a' },
  { host: 'ne.han.kr', name: '국가교육위원회', botId: 'e580c5d4-b89f-4b54-981e-d5b96328448b' },
  {
    host: 'ngcc.han.kr',
    name: '사행산업통합감독위원회',
    botId: '88ff4a6a-2d98-4d41-b140-b0210cd50fc3',
  },
  { host: 'niied.han.kr', name: '국립국제교육원', botId: 'b7393ef4-8f60-4d36-97fb-1b60f0ca2acf' },
  { host: 'nowon.han.kr', name: '노원구청', botId: 'b3372524-e614-481f-81a1-9b5e983fda08' },
  { host: 'oka.han.kr', name: '재외동포청', botId: 'e047ddaf-47bb-4856-abef-12d67f7c9156' },
  { host: 'paju.han.kr', name: '파주시', botId: 'b69400dd-e9ad-4ea6-8f06-7776c07d2f71' },
  { host: 'pyeongtaek.han.kr', name: '평택시', botId: 'eaca31f0-cabd-4567-bbfc-a09f22c28cfd' },
  { host: 'sacheon.han.kr', name: '사천시', botId: '0bb24ee0-e522-4776-96b3-05f582b66fae' },
  { host: 'sb.han.kr', name: '성북구청', botId: 'b61ca52f-a3e1-4be5-a484-8fe87ff1dfaf' },
  { host: 'sdm.han.kr', name: '서대문구청', botId: 'a5889f01-ac81-4fc2-a367-60378299fab2' },
  { host: 'sejong.han.kr', name: 'sejong', botId: 'bd198825-4c10-4495-bdae-b1bcbb2b37be' },
  { host: 'sen.han.kr', name: '서울시교육청', botId: '55b2363d-3d73-4a8f-bcf0-b7ec5f4eb904' },
  { host: 'seocho.han.kr', name: '서초구청', botId: '56d64ffa-9056-45ae-aeb2-33d7d0d9bedb' },
  { host: 'seoul.han.kr', name: '서울시청', botId: '2f12b4a4-a128-4f54-aa74-b18cc2ae6ea5' },
  {
    host: 'seoulsports.han.kr',
    name: '서울시 생활체육포털',
    botId: 'b357e223-cec2-423a-abd4-3b4f6244d0b8',
  },
  { host: 'smuseum.han.kr', name: '서울역사박물관', botId: '47cdeca7-5711-443f-b4c3-909981af03e1' },
  { host: 'songpa.han.kr', name: '송파구청', botId: '0f5f831c-1cbf-4d9e-966e-f414f6ae0dd1' },
  { host: 'songpalearn.han.kr', name: '송파런', botId: 'b7ebe5ed-eb0a-4c6f-af2b-5cb2679d10e8' },
  { host: 'suncheon.han.kr', name: '순천시청', botId: '7a6bdc7e-0ee0-49b1-9ae8-626aed84c59d' },
  { host: 'sungdong.han.kr', name: '성동구청', botId: '7ff9a5e5-d7cb-4311-b195-9188e3c24940' },
  { host: 'sungshin.han.kr', name: 'sungshin', botId: '88163127-bb8a-4b59-9b12-0ce1f87d953e' },
  { host: 'suseong.han.kr', name: '대구 수성구청', botId: 'a6621896-175e-4810-8f2d-0234b2752db6' },
  { host: 'suwon.han.kr', name: '수원시', botId: 'ad1d9dbf-5165-4ad7-af7d-bf1850e784ee' },
  { host: 'venture.han.kr', name: '벤처기업협회', botId: '089fec62-dd5d-4fc7-8342-29b423b1f4d7' },
  { host: 'yangju.han.kr', name: '양주시청', botId: '8eddbb4b-285c-4b1f-b7d1-9c9e762a914c' },
  { host: 'ydp.han.kr', name: '영등포구청', botId: '734545fc-daa5-454b-8f8f-9db7327151da' },
  { host: 'yongin.han.kr', name: '용인시청', botId: '1922afc5-262b-44f6-9cac-742c7b8fce25' },
  {
    host: 'yongsan.han.kr',
    name: '용산구시설관리공단',
    botId: '13f768be-f65f-4891-b4b1-01ad94820b0a',
  },
  { host: 'youthcenter.han.kr', name: '온통청년', botId: '78b10363-90a5-4686-814e-b09a5c1db554' },
  { host: 'yuseong.han.kr', name: '유성구청', botId: '0e0c4710-7aa9-4f50-a8f8-a203927e9db6' },
];

const normalize = (value: string): string => value.replaceAll(/\s+/g, '').toLowerCase();

export const slugOf = (institution: Institution): string =>
  institution.host.slice(0, institution.host.indexOf('.'));

export const selectInstitutions = (
  selector: string,
  from: readonly Institution[] = institutions,
): readonly Institution[] => {
  const needle = normalize(selector);
  if (needle === '') return [];

  const exact = from.filter(
    (institution) => institution.host === needle || slugOf(institution) === needle,
  );
  if (exact.length > 0) return exact;
  return from.filter((institution) => normalize(institution.name).includes(needle));
};
