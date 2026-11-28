INSERT OR IGNORE INTO categories (id,name,sort_order) VALUES
  ('phone','手机 / 通信',1),
  ('bank','银行卡奖励',2),
  ('itin','ITIN 资源',3);

INSERT OR IGNORE INTO sources (id,name,url) VALUES
  ('usac-lifeline','USAC · FCC 联邦项目','https://www.lifelinesupport.org/'),
  ('airtalk-wireless','AirTalk Wireless','https://airtalkwireless.com/'),
  ('t-mobile','T-Mobile','https://www.t-mobile.com/offers/free-trial'),
  ('visible-plans','Visible by Verizon · 套餐','https://www.visible.com/plans'),
  ('visible-trial','Visible by Verizon · 试用','https://www.visible.com/free-trial'),
  ('chase','Chase','https://www.chase.com/personal/offers/chase-total-checking-account-offer'),
  ('irs-vita-itin','IRS · 美国国税局','https://www.irs.gov/tin/itin/volunteer-income-tax-assistance-vita-sites-with-itin-services');

INSERT OR IGNORE INTO records (id,title,provider,category_id,summary,amount,details,source_url,tags,verified_at,sort_order) VALUES
('lifeline-communication','Lifeline 通信费用补助','USAC · FCC 联邦项目','phone','降低合资格家庭的电话、互联网或捆绑服务月费；这是服务折扣，不是现金返还。','最高 $9.25 / 月 · 部落地区最高 $34.25','全美 · 资格需核验','https://www.lifelinesupport.org/','["收入或项目资格","每户一项","需参加计划的服务商"]','2026-11-28',1),
('airtalk-lifeline','符合资格可申请免费 Lifeline 服务','AirTalk Wireless','phone','服务、设备及可用套餐因州和地址而异；加州页面另列 $0/月方案。免费手机不保证所有地区都有。','页面宣传最高 10GB · 无限通话与短信','先查看所在地可用性','https://airtalkwireless.com/','["Lifeline 合资格用户","邮编可用性不同","设备可能因州而异"]','2026-11-28',2),
('tmobile-trial','T-Mobile Trial 网络试用','T-Mobile','phone','使用现有号码和运营商试用 T-Mobile 网络；到期自动结束。需兼容、已解锁且支持 eSIM 的手机。','$0 · 30 天 · 无信用卡','资格与地区以 T-Life 注册页为准','https://www.t-mobile.com/offers/free-trial','["非 T-Mobile 用户","eSIM 设备","覆盖因地区而异"]','2026-11-28',3),
('visible-holidayhack','月付计划优惠码 HOLIDAYHACK','Visible by Verizon','phone','新会员月付计划结账输入代码：Visible、Visible+、Visible+ Pro 分别减 $6/月，优惠期限各不相同。','页面展示 $19 / $29 / $39 每月','最长 12 / 36 / 60 个月','https://www.visible.com/plans','["新会员","须手动输入代码","非年付计划"]','2026-11-28',4),
('visible-esim-trial','Visible 免费 eSIM 试用','Visible by Verizon','phone','试用 Visible 网络最多 15 天。官方条款限定美国境内、已解锁且兼容的 eSIM iPhone；每人或设备每 12 个月限一次。','$0 · 无信用卡 · 无自动续费','覆盖及设备须官网核验','https://www.visible.com/free-trial','["非 Visible 用户","兼容 iPhone","美国境内"]','2026-11-28',5),
('chase-total-checking-400','Chase Total Checking® 开户奖励','Chase','bank','新客户开户并按时完成直接存款条件可获奖励。账户有 $15/月服务费，需满足官网条件才可免除。','$400 · 90 天内合格直接存款 $1,000','本优惠未核实 ITIN 适用性','https://www.chase.com/personal/offers/chase-total-checking-account-offer','["新客户 / 需审批","奖励有资格限制","页面未列截止日"]','2026-11-28',6),
('irs-vita-itin-assistance','部分 VITA 站点可免费协助申请 ITIN','IRS · 美国国税局','itin','IRS 列出的部分 VITA 站点及设有 ITIN 服务的纳税人援助中心，可提供免费申请协助；须预约，地点有限。','免费 · 仅限提供 ITIN 服务的站点','代理服务费用可能不同','https://www.irs.gov/tin/itin/volunteer-income-tax-assistance-vita-sites-with-itin-services','["部分州 / 站点","预约办理","不是商业优惠"]','2026-11-28',7);
