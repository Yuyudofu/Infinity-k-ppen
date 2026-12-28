# Infinity-k-ppen
無限ケッペン
基本AIで作ってますが、大事そうな部分はちゃんと自分で処理してます

親玉
https://www.nodc.noaa.gov/archive/arc0216/0253808/6.6/data/0-data/WMO-Normals-9120-Readme.pdf

以下、ケッペン判定ロジックを記載します<br>
<br>
＜定義＞<br>
- $n$月の月平均気温を$T_n$、月平均降水量を$P_n$とする。<br>
- 5月から10月までの区間を「$X$区間」、11月から4月までの区間を「$Y$区間」とする<br>
- 「最暖月平均気温$T_{max}$」を$max(T_1, T_2, ... ,T_{12})$と定義する<br>
- 「最寒月平均気温$T_{min}$」を$min(T_1, T_2, ... ,T_{12})$と定義する<br>
- 「年平均気温$T_{ave}$」を$average(T_1, T_2, ... ,T_{12})$と定義する<br>
- 「最多雨月降水量$P_{max}$」を$max(P_1, P_2, ... ,P_{12})$と定義する<br>
- 「最少雨月降水量$P_{min}$」を$min(P_1, P_2, ... ,P_{12})$と定義する<br>
- 「年平均降水量$P_{ave}$」を$average(P_1, P_2, ... ,P_{12})$と定義する<br>
- 「年合計降水量$P_{sum}$」を$sum(P_1 + P_2 + ... + P_{12})$と定義する<br>

＜手順＞<br>
[0 .0]{<br>
- $T_1$と$T_7$を比較し、北半球・南半球を特定する。<br>
	if ($T_1$ < $T_7$) 北半球（「夏」は$X$区間, 「冬」は$Y$区間）<br>
	if ($T_1$ > $T_7$) 南半球（「冬」は$X$区間, 「夏」は$Y$区間）

}<br>
[0 .1]{<br>
- $T_{max}$を見る。<br>
	if ($T_{max}$ < 10) 寒帯（E）⇒ [E. 1]へ<br>
	else 寒帯ではない⇒下へ<br>
- 乾燥帯地域となるか？<br>
	乾燥限界値$r$を求める。<br>
	if(年中多雨（f型）) $r = 20(T_{ave} + 7)$<br>
	else if(冬に乾燥（w型）) $r = 20(T_{ave} + 14)$<br>
	else if(夏に乾燥（s型）) $r = 20T_{ave}$<br>
	
- if ($P_{sum}$が$r$に達しない) 乾燥帯（B）⇒[B. 1]へ<br>
	else 乾燥帯ではない⇒下へ<br>

- $T_{max}$, $T_{min}$を見る。<br>
	if($T_{min} >= 18$)熱帯（A）⇒[A.1]へ<br>
	else if( $T_{max} >= 10$ && $-3 <= T_{min} < 18$) 温帯（C）⇒[C.1]へ<br>
	else if( $T_{max} >= 10$ && $T_{min} < -3$) 亜寒帯（D）⇒[D.1]へ

}

[A.1]{<br>
- 降水量を確認する<br>
	if($P_{min} >= 60$) Af<br>
	else if($(100 - 0.04 * P_{sum}) < P_{min} < 60$) Am<br>
	else if($P_{min} < 60$ && $P_{min} <= (100 - 0.04 * P_{sum})$) Aw

}

[B.1]{<br>
-　乾燥限界値との差をもう一度確認する<br>
	if($P_{sum}$が乾燥限界$r$の半分未満) BW<br>
	else if($P_{sum}$が乾燥限界$r$の半分以上)BS
	
}

[C.1]{<br>
- 降水量を確認する<br>
	if((最多雨月が夏にある) && $10P_{min} <= P_{max}$) Cw<br>
	else if((最多雨月が冬にある) && $3P_{min} <= P_{max}$ && $P_{min} < 30$) Cs<br>
	else {<br>
		if($T_{max} >= 22$) Cfa<br>
		else if($T_{max} < 22$) Cfb<br>
	}
	
}

[D.1]{<br>
- 降水量を確認する<br>
	if((最多雨月が夏にある) && $10P_{min} <= P_{max}$) Dw<br>
	else Df

}<br>
[E.1]{<br>
	if($0 <= T_{max} < 10$) ET<br>
	else if($T_{max} < 0$)EF
	
}<br>
